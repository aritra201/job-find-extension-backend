'use strict';

/** @param {import('sequelize').QueryInterface} queryInterface */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('user_ai_configs').catch(() => null);
    if (!table) return;

    if (!table.key_name) {
      await queryInterface.addColumn('user_ai_configs', 'key_name', {
        type: Sequelize.STRING(80),
        allowNull: false,
        defaultValue: '',
      });
    }

    await queryInterface.sequelize.query(`
      UPDATE user_ai_configs
      SET key_name = TRIM(
        CONCAT(
          CASE WHEN ai_provider = 2 THEN 'Gemini' ELSE 'OpenAI' END,
          ' · ',
          LEFT(api_model, 60)
        )
      )
      WHERE COALESCE(TRIM(key_name), '') = '';
    `);
  },

  async down(queryInterface) {
    const table = await queryInterface.describeTable('user_ai_configs').catch(() => null);
    if (!table?.key_name) return;
    await queryInterface.removeColumn('user_ai_configs', 'key_name');
  },
};
