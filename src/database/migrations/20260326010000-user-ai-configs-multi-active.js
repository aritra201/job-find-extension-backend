'use strict';

/** @param {import('sequelize').QueryInterface} queryInterface */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('user_ai_configs').catch(() => null);
    if (!table) {
      await queryInterface.createTable('user_ai_configs', {
        id: {
          type: Sequelize.INTEGER,
          primaryKey: true,
          autoIncrement: true,
          allowNull: false,
        },
        user_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        ai_provider: { type: Sequelize.SMALLINT, allowNull: false },
        api_model: { type: Sequelize.STRING(120), allowNull: false },
        api_key: { type: Sequelize.TEXT, allowNull: false },
        is_active: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
      });
      await queryInterface.addIndex('user_ai_configs', ['user_id'], {
        name: 'user_ai_configs_user_id_idx',
      });
      return;
    }

    if (!table.is_active) {
      await queryInterface.addColumn('user_ai_configs', 'is_active', {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      });
    }

    await queryInterface.sequelize.query(`
      UPDATE user_ai_configs SET is_active = true
      WHERE id IN (
        SELECT DISTINCT ON (user_id) id
        FROM user_ai_configs
        ORDER BY user_id, updated_at DESC NULLS LAST, id DESC
      );
    `);

    await queryInterface.sequelize.query(`
      DO $$
      DECLARE r RECORD;
      BEGIN
        FOR r IN
          SELECT c.conname
          FROM pg_constraint c
          JOIN pg_class t ON c.conrelid = t.oid
          WHERE t.relname = 'user_ai_configs'
            AND c.contype = 'u'
            AND array_length(c.conkey, 1) = 1
            AND (
              SELECT a.attname
              FROM pg_attribute a
              WHERE a.attrelid = t.oid AND a.attnum = c.conkey[1]
            ) = 'user_id'
        LOOP
          EXECUTE format('ALTER TABLE user_ai_configs DROP CONSTRAINT %I', r.conname);
        END LOOP;
      END $$;
    `).catch(() => undefined);
  },

  async down(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('user_ai_configs').catch(() => null);
    if (!table?.is_active) return;
    await queryInterface.removeColumn('user_ai_configs', 'is_active');
  },
};
