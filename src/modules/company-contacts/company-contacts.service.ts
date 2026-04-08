import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Op } from 'sequelize';
import type { Queue } from 'bullmq';

import {
  COMPANY_CONTACT_PROCESSING_JOBS,
  QUEUE_NAMES,
  type CompanyContactProcessingJobData,
} from 'src/common/constant/queues.constants';
import { AuthService } from 'src/modules/auth/auth.service';
import { Company } from 'src/modules/models/company.entity';
import { CompanyContact } from 'src/modules/models/company-contact.entity';
import { CompanyContactSource } from 'src/modules/models/company-contact-source.entity';
import { Job } from 'src/modules/models/job.entity';
import type {
  CaptureCompanyContactRowDto,
  CaptureCompanyContactsDto,
} from './dto/capture-company-contacts.dto';

export type CompanyPublicDto = {
  id: number;
  name: string;
  domain: string | null;
  website_url: string | null;
  linkedin_url: string | null;
};

export type CompanyContactPublicDto = {
  id: number;
  company_id: number;
  job_id: number | null;
  full_name: string | null;
  title: string | null;
  email: string | null;
  phone: string | null;
  linkedin_profile_url: string | null;
  source: string;
  confidence_score: number;
  verification_status: string;
  selected_for_outreach: boolean;
  company?: CompanyPublicDto;
  created_at: Date;
};

export type CaptureCompanyContactsResponse = {
  company: CompanyPublicDto;
  contacts: CompanyContactPublicDto[];
  sources_created: number;
  queued: boolean;
};

function normalizeDomain(input?: string | null, pageUrl?: string): string | null {
  const raw = (input || '').trim().toLowerCase();
  if (raw) {
    try {
      if (raw.includes('://')) {
        return new URL(raw).hostname.replace(/^www\./, '');
      }
      return raw.replace(/^www\./, '');
    } catch {
      return raw.replace(/^www\./, '');
    }
  }
  if (!pageUrl) return null;
  try {
    return new URL(pageUrl).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function normalizeLinkedIn(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    if (!u.hostname.toLowerCase().includes('linkedin.com')) return url.trim();
    const path = `${u.pathname}`.replace(/\/$/, '');
    return `https://www.linkedin.com${path.split('?')[0]}`;
  } catch {
    return url.trim() || null;
  }
}

function normalizeEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const e = email.trim().toLowerCase();
  return e || null;
}

function normalizeName(name: string | null | undefined): string | null {
  if (!name) return null;
  const n = name.replace(/\s+/g, ' ').trim();
  return n || null;
}

function rowHasSignal(row: CaptureCompanyContactRowDto): boolean {
  return Boolean(
    normalizeName(row.full_name ?? undefined) ||
      normalizeEmail(row.email ?? undefined) ||
      normalizeLinkedIn(row.linkedin_url ?? undefined) ||
      (row.phone && row.phone.trim()),
  );
}

@Injectable()
export class CompanyContactsService {
  private readonly logger = new Logger(CompanyContactsService.name);

  constructor(
    private readonly authService: AuthService,
    @InjectModel(Company)
    private readonly companyModel: typeof Company,
    @InjectModel(CompanyContact)
    private readonly contactModel: typeof CompanyContact,
    @InjectModel(CompanyContactSource)
    private readonly sourceModel: typeof CompanyContactSource,
    @InjectModel(Job)
    private readonly jobModel: typeof Job,
    @InjectQueue(QUEUE_NAMES.COMPANY_CONTACT_PROCESSING)
    private readonly contactProcessingQueue: Queue<CompanyContactProcessingJobData>,
  ) {}

  private async requireUserId(authorization?: string): Promise<number> {
    const me = await this.authService.me(authorization);
    return me.id as number;
  }

  private toCompanyDto(row: Company): CompanyPublicDto {
    const p = row.get({ plain: true }) as unknown as Record<string, unknown>;
    return {
      id: p.id as number,
      name: p.name as string,
      domain: (p.domain as string | null) ?? null,
      website_url: (p.website_url as string | null) ?? null,
      linkedin_url: (p.linkedin_url as string | null) ?? null,
    };
  }

  private toContactDto(
    row: CompanyContact,
    company?: Company,
  ): CompanyContactPublicDto {
    const p = row.get({ plain: true }) as unknown as Record<string, unknown>;
    const base: CompanyContactPublicDto = {
      id: p.id as number,
      company_id: p.company_id as number,
      job_id: (p.job_id as number | null) ?? null,
      full_name: (p.full_name as string | null) ?? null,
      title: (p.title as string | null) ?? null,
      email: (p.email as string | null) ?? null,
      phone: (p.phone as string | null) ?? null,
      linkedin_profile_url: (p.linkedin_profile_url as string | null) ?? null,
      source: p.source as string,
      confidence_score: p.confidence_score as number,
      verification_status: p.verification_status as string,
      selected_for_outreach: Boolean(p.selected_for_outreach),
      created_at: (p.createdAt as Date) ?? (p.created_at as Date),
    };
    if (company) {
      base.company = this.toCompanyDto(company);
    }
    return base;
  }

  private async findOrCreateCompany(
    userId: number,
    companyName: string,
    domain: string | null,
    pageUrl: string,
  ): Promise<Company> {
    let company: Company | null = null;
    if (domain) {
      company = await this.companyModel.findOne({
        where: { user_id: userId, domain },
      });
    }
    if (!company) {
      company = await this.companyModel.findOne({
        where: { user_id: userId, name: companyName },
      });
    }
    if (company) {
      const patch: Partial<Company> = {};
      if (domain && !company.domain) patch.domain = domain;
      if (!company.website_url && pageUrl) {
        try {
          patch.website_url = new URL(pageUrl).origin;
        } catch {
          patch.website_url = pageUrl;
        }
      }
      if (Object.keys(patch).length) {
        await company.update(patch);
      }
      return company.reload();
    }
    let websiteUrl: string | null = null;
    try {
      websiteUrl = new URL(pageUrl).origin;
    } catch {
      websiteUrl = pageUrl;
    }
    return this.companyModel.create({
      user_id: userId,
      name: companyName,
      domain,
      website_url: websiteUrl,
      linkedin_url: null,
    } as never);
  }

  private async findDuplicateContact(
    companyId: number,
    userId: number,
    row: CaptureCompanyContactRowDto,
  ): Promise<CompanyContact | null> {
    const email = normalizeEmail(row.email ?? undefined);
    const li = normalizeLinkedIn(row.linkedin_url ?? undefined);
    const name = normalizeName(row.full_name ?? undefined);
    const or: Record<string, unknown>[] = [];
    if (email) or.push({ email });
    if (li) or.push({ linkedin_profile_url: li });
    if (name) or.push({ full_name: name });
    if (!or.length) return null;
    return this.contactModel.findOne({
      where: {
        company_id: companyId,
        user_id: userId,
        [Op.or]: or,
      },
    });
  }

  async capture(
    authorization: string | undefined,
    body: CaptureCompanyContactsDto,
  ): Promise<CaptureCompanyContactsResponse> {
    const userId = await this.requireUserId(authorization);
    const rows = body.contacts.filter(rowHasSignal);
    if (!rows.length) {
      throw new BadRequestException(
        'Each contact must include at least one of: name, email, phone, or LinkedIn URL',
      );
    }

    let jobId: number | null = null;
    if (body.job_id != null) {
      const job = await this.jobModel.findOne({
        where: { id: body.job_id, user_id: userId },
      });
      if (!job) {
        throw new NotFoundException('Job not found');
      }
      jobId = job.id;
    }

    const domain = normalizeDomain(body.company_domain ?? null, body.page_url);
    const company = await this.findOrCreateCompany(
      userId,
      body.company_name.trim(),
      domain,
      body.page_url,
    );

    const saved: CompanyContact[] = [];
    let sourcesCreated = 0;

    for (const row of rows) {
      const fullName = normalizeName(row.full_name ?? undefined);
      const title = row.job_title?.trim() || null;
      const email = normalizeEmail(row.email ?? undefined);
      const phone = row.phone?.trim() || null;
      const linkedin = normalizeLinkedIn(row.linkedin_url ?? undefined);

      let contact = await this.findDuplicateContact(company.id, userId, row);
      if (!contact) {
        contact = await this.contactModel.create({
          user_id: userId,
          company_id: company.id,
          job_id: jobId,
          full_name: fullName,
          first_name: null,
          last_name: null,
          title,
          department: null,
          linkedin_profile_url: linkedin,
          email,
          phone,
          source: body.source,
          confidence_score: 55,
          verification_status: 'unverified',
          selected_for_outreach: false,
        } as never);
      } else {
        const patch: Partial<CompanyContact> = {};
        if (fullName && !contact.full_name) patch.full_name = fullName;
        if (title && !contact.title) patch.title = title;
        if (email && !contact.email) patch.email = email;
        if (phone && !contact.phone) patch.phone = phone;
        if (linkedin && !contact.linkedin_profile_url) {
          patch.linkedin_profile_url = linkedin;
        }
        if (jobId && !contact.job_id) patch.job_id = jobId;
        if (Object.keys(patch).length) {
          await contact.update(patch);
          contact = await contact.reload();
        }
      }

      await this.sourceModel.create({
        contact_id: contact.id,
        page_url: body.page_url,
        source_type: body.source,
        raw_text: body.raw_text ?? null,
        raw_payload_json: { row } as Record<string, unknown>,
      } as never);
      sourcesCreated += 1;
      saved.push(contact);
    }

    const contactIds = [...new Set(saved.map((c) => c.id))];
    let queued = false;
    try {
      await this.contactProcessingQueue.add(
        COMPANY_CONTACT_PROCESSING_JOBS.PROCESS_CAPTURE,
        { contactIds },
        { jobId: `cc-${company.id}-${Date.now()}` },
      );
      queued = true;
    } catch (e) {
      this.logger.warn(
        `Could not enqueue company-contact-processing: ${e instanceof Error ? e.message : e}`,
      );
    }

    const freshCompany = await this.companyModel.findByPk(company.id);
    return {
      company: this.toCompanyDto(freshCompany!),
      contacts: saved.map((c) => this.toContactDto(c)),
      sources_created: sourcesCreated,
      queued,
    };
  }

  async listForJob(
    authorization: string | undefined,
    jobId: number,
  ): Promise<CompanyContactPublicDto[]> {
    const userId = await this.requireUserId(authorization);
    const job = await this.jobModel.findOne({
      where: { id: jobId, user_id: userId },
    });
    if (!job) {
      throw new NotFoundException('Job not found');
    }
    const rows = await this.contactModel.findAll({
      where: { user_id: userId, job_id: jobId },
      include: [{ model: Company, required: true }],
      order: [['confidence_score', 'DESC'], ['id', 'DESC']],
    });
    return rows.map((r) => this.toContactDto(r, r.company));
  }

  async listForCompany(
    authorization: string | undefined,
    companyId: number,
  ): Promise<CompanyContactPublicDto[]> {
    const userId = await this.requireUserId(authorization);
    const company = await this.companyModel.findOne({
      where: { id: companyId, user_id: userId },
    });
    if (!company) {
      throw new NotFoundException('Company not found');
    }
    const rows = await this.contactModel.findAll({
      where: { user_id: userId, company_id: companyId },
      include: [{ model: Company, required: true }],
      order: [['confidence_score', 'DESC'], ['id', 'DESC']],
    });
    return rows.map((r) => this.toContactDto(r, r.company));
  }

  async listAll(
    authorization: string | undefined,
    limit = 100,
  ): Promise<CompanyContactPublicDto[]> {
    const userId = await this.requireUserId(authorization);
    const rows = await this.contactModel.findAll({
      where: { user_id: userId },
      include: [{ model: Company, required: true }],
      order: [['created_at', 'DESC'], ['id', 'DESC']],
      limit: Math.min(Math.max(limit, 1), 200),
    });
    return rows.map((r) => this.toContactDto(r, r.company));
  }

  async setSelected(
    authorization: string | undefined,
    contactId: number,
    selected: boolean,
  ): Promise<CompanyContactPublicDto> {
    const userId = await this.requireUserId(authorization);
    const row = await this.contactModel.findOne({
      where: { id: contactId, user_id: userId },
      include: [{ model: Company, required: true }],
    });
    if (!row) {
      throw new NotFoundException('Contact not found');
    }
    await row.update({ selected_for_outreach: selected } as never);
    await row.reload({ include: [Company] });
    return this.toContactDto(row, row.company);
  }
}
