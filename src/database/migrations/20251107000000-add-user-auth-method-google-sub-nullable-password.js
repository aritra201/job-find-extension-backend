'use strict';

/** @param {import('sequelize').QueryInterface} queryInterface */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('users', 'auth_method', {
      type: Sequelize.STRING(20),
      allowNull: false,
      defaultValue: 'local',
    });
    await queryInterface.addColumn('users', 'google_sub', {
      type: Sequelize.STRING(255),
      allowNull: true,
      unique: true,
    });
    await queryInterface.changeColumn('users', 'password_hash', {
      type: Sequelize.STRING(255),
      allowNull: true,
    });
    await queryInterface.sequelize.query(`
      UPDATE users SET auth_method = 'local' WHERE auth_method IS NULL OR auth_method = '';
    `);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.removeColumn('users', 'google_sub');
    await queryInterface.removeColumn('users', 'auth_method');
    await queryInterface.changeColumn('users', 'password_hash', {
      type: Sequelize.STRING(255),
      allowNull: false,
    });
  },
};
