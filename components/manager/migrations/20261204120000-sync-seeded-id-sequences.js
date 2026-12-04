const SEQUENCES = [
  ['unit_access', 'unit_access_id_seq'],
  ['ui_filters', 'ui_filters_id_seq'],
  ['event_types', 'event_types_id_seq'],
  ['gateway_types', 'gateway_types_id_seq'],
  ['workflow_statuses', 'workflow_statuses_id_seq'],
];

module.exports = {
  async up(queryInterface) {
    for (const [table, sequence] of SEQUENCES) {
      await queryInterface.sequelize.query(`
        SELECT setval('public.${sequence}', m)
        FROM (SELECT max(id) AS m FROM public.${table}) t
        WHERE m IS NOT NULL
          AND m >= (SELECT CASE WHEN is_called THEN last_value ELSE last_value - 1 END FROM public.${sequence});
      `);
    }
  },

  // Sequence positions are not restored: doing so would re-create the id collision.
  async down() {},
};
