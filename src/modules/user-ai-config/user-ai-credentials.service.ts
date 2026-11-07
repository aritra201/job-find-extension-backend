import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { Sequelize, Transaction, UniqueConstraintError } from 'sequelize';

import { RESUME_PARSE_AI_PROVIDER } from 'src/common/constant/resume-parse-ai.constant';
import { UserAiKeyNotConfiguredException } from 'src/common/exceptions/user-ai-key.exceptions';
import { User } from 'src/modules/models/user.entity';
import { UserAiConfig } from 'src/modules/models/user-ai-config.entity';

export type ResolvedUserAiCredentials = {
  provider: 1 | 2;
  model: string;
  apiKey: string;
};

export type UserAiConfigItemDto = {
  id: number;
  key_name: string;
  ai_provider: number;
  api_model: string;
  api_key_preview: string | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
};

export type UserAiConfigSummaryDto = {
  items: UserAiConfigItemDto[];
  active: UserAiConfigItemDto | null;
  has_api_key: boolean;
};

@Injectable()
export class UserAiCredentialsService {
  constructor(
    @InjectModel(UserAiConfig)
    private readonly userAiConfigModel: typeof UserAiConfig,
    @InjectModel(User)
    private readonly userModel: typeof User,
    @InjectConnection()
    private readonly sequelize: Sequelize,
  ) {}

  maskKey(key: string): string | null {
    const t = key.trim();
    if (!t) return null;
    if (t.length <= 8) return '••••••••';
    return `${'•'.repeat(Math.min(24, t.length - 4))}${t.slice(-4)}`;
  }

  private providerLabel(provider: number): string {
    return provider === RESUME_PARSE_AI_PROVIDER.GEMINI ? 'Gemini' : 'OpenAI';
  }

  private normalizeKeyName(
    raw: string | undefined,
    provider: number,
    apiModel: string,
  ): string {
    const trimmed = (raw ?? '').trim();
    if (trimmed) return trimmed.slice(0, 80);
    return `${this.providerLabel(provider)} · ${apiModel}`.slice(0, 80);
  }

  private toItem(row: UserAiConfig): UserAiConfigItemDto {
    const plain = row.get({ plain: true }) as unknown as Record<string, unknown>;
    const key = String(plain.api_key ?? '').trim();
    const provider = plain.ai_provider as number;
    const apiModel = plain.api_model as string;
    const storedName = String(plain.key_name ?? '').trim();
    return {
      id: plain.id as number,
      key_name: storedName || this.normalizeKeyName(undefined, provider, apiModel),
      ai_provider: provider,
      api_model: apiModel,
      api_key_preview: key ? this.maskKey(key) : null,
      is_active: Boolean(plain.is_active),
      created_at: plain.createdAt as Date,
      updated_at: plain.updatedAt as Date,
    };
  }

  private normalizeProvider(value: number): 1 | 2 {
    return value === RESUME_PARSE_AI_PROVIDER.GEMINI
      ? RESUME_PARSE_AI_PROVIDER.GEMINI
      : RESUME_PARSE_AI_PROVIDER.OPENAI;
  }

  private async deactivateAllForUser(userId: number, transaction?: Transaction): Promise<void> {
    await this.userAiConfigModel.update(
      { is_active: false },
      { where: { user_id: userId }, transaction },
    );
  }

  async listForUser(userId: number): Promise<UserAiConfigSummaryDto> {
    const rows = await this.userAiConfigModel.findAll({
      where: { user_id: userId },
      order: [
        ['is_active', 'DESC'],
        ['updatedAt', 'DESC'],
      ],
    });
    const items = rows.map((r) => this.toItem(r));
    const active = items.find((i) => i.is_active) ?? null;
    return {
      items,
      active,
      has_api_key: Boolean(active?.api_key_preview),
    };
  }

  async getUserEmail(userId: number): Promise<string | null> {
    const user = await this.userModel.findByPk(userId, { attributes: ['email'] });
    return user?.email ?? null;
  }

  async resolveForUser(userId: number): Promise<ResolvedUserAiCredentials | null> {
    const row = await this.userAiConfigModel.findOne({
      where: { user_id: userId, is_active: true },
    });
    if (!row) return null;
    const apiKey = row.api_key?.trim() ?? '';
    const model = row.api_model?.trim() ?? '';
    if (!apiKey || !model) return null;
    const provider = row.ai_provider === RESUME_PARSE_AI_PROVIDER.GEMINI ? 2 : 1;
    return { provider, model, apiKey };
  }

  async requireForUser(userId: number): Promise<ResolvedUserAiCredentials> {
    const creds = await this.resolveForUser(userId);
    if (!creds) {
      throw new UserAiKeyNotConfiguredException();
    }
    return creds;
  }

  private async requireOwnedRow(userId: number, id: number): Promise<UserAiConfig> {
    const row = await this.userAiConfigModel.findOne({
      where: { id, user_id: userId },
    });
    if (!row) {
      throw new NotFoundException('AI config not found');
    }
    return row;
  }

  async createForUser(
    userId: number,
    payload: {
      ai_provider: number;
      key_name?: string;
      api_model: string;
      api_key: string;
      set_active?: boolean;
    },
  ): Promise<UserAiConfigSummaryDto> {
    const provider = this.normalizeProvider(payload.ai_provider);
    const apiModel = payload.api_model.trim().slice(0, 120);
    const keyName = this.normalizeKeyName(payload.key_name, provider, apiModel);
    const apiKey = payload.api_key.trim();
    if (!apiKey) {
      throw new UserAiKeyNotConfiguredException('API key is required.');
    }
    if (!apiModel) {
      throw new BadRequestException('Model is required.');
    }

    const setActive = payload.set_active !== false;

    try {
      await this.sequelize.transaction(async (transaction) => {
        if (setActive) {
          await this.deactivateAllForUser(userId, transaction);
        }
        await this.userAiConfigModel.create(
          {
            user_id: userId,
            ai_provider: provider,
            key_name: keyName,
            api_model: apiModel,
            api_key: apiKey,
            is_active: setActive,
          } as never,
          { transaction },
        );
      });
    } catch (err) {
      if (err instanceof UniqueConstraintError) {
        throw new BadRequestException(
          'Cannot add another API key: the database still allows only one key per account. Run backend migration 20260326010000-user-ai-configs-multi-active or node scripts/create-user-ai-configs-table.js, then try again.',
        );
      }
      throw err;
    }

    return this.listForUser(userId);
  }

  async updateForUser(
    userId: number,
    id: number,
    payload: {
      ai_provider?: number;
      key_name?: string;
      api_model?: string;
      api_key?: string;
    },
  ): Promise<UserAiConfigSummaryDto> {
    const row = await this.requireOwnedRow(userId, id);

    if (payload.ai_provider !== undefined) {
      row.ai_provider = this.normalizeProvider(payload.ai_provider);
    }
    if (payload.key_name !== undefined) {
      const name = payload.key_name.trim();
      if (!name) throw new BadRequestException('Key name cannot be empty');
      row.key_name = name.slice(0, 80);
    }
    if (payload.api_model !== undefined) {
      const name = payload.api_model.trim();
      if (!name) throw new BadRequestException('Model cannot be empty');
      row.api_model = name.slice(0, 120);
    }
    if (payload.api_key !== undefined) {
      const key = payload.api_key.trim();
      if (key.length >= 8) {
        row.api_key = key;
      }
    }
    await row.save();
    return this.listForUser(userId);
  }

  async activateForUser(userId: number, id: number): Promise<UserAiConfigSummaryDto> {
    const row = await this.requireOwnedRow(userId, id);

    await this.sequelize.transaction(async (transaction) => {
      await this.deactivateAllForUser(userId, transaction);
      row.is_active = true;
      await row.save({ transaction });
    });

    return this.listForUser(userId);
  }

  async deactivateForUser(userId: number, id: number): Promise<UserAiConfigSummaryDto> {
    const row = await this.requireOwnedRow(userId, id);
    if (!row.is_active) {
      return this.listForUser(userId);
    }
    row.is_active = false;
    await row.save();
    return this.listForUser(userId);
  }

  async deleteForUser(userId: number, id: number): Promise<UserAiConfigSummaryDto> {
    const row = await this.requireOwnedRow(userId, id);
    const wasActive = row.is_active;
    await row.destroy();

    if (wasActive) {
      const latest = await this.userAiConfigModel.findOne({
        where: { user_id: userId },
        order: [['updatedAt', 'DESC']],
      });
      if (latest) {
        latest.is_active = true;
        await latest.save();
      }
    }

    return this.listForUser(userId);
  }

  async revealKeyForUser(userId: number, id: number): Promise<{ api_key: string }> {
    const row = await this.requireOwnedRow(userId, id);
    const apiKey = row.api_key?.trim() ?? '';
    if (!apiKey) {
      throw new BadRequestException('No key stored for this entry');
    }
    return { api_key: apiKey };
  }

  /** @deprecated Use createForUser — kept for compatibility with older clients. */
  async upsertForUser(
    userId: number,
    payload: { ai_provider: number; api_model: string; api_key?: string; key_name?: string },
  ): Promise<UserAiConfigSummaryDto> {
    const key = (payload.api_key ?? '').trim();
    if (!key) {
      throw new UserAiKeyNotConfiguredException('API key is required.');
    }
    return this.createForUser(userId, {
      ai_provider: payload.ai_provider,
      key_name: payload.key_name,
      api_model: payload.api_model,
      api_key: key,
      set_active: true,
    });
  }
}
