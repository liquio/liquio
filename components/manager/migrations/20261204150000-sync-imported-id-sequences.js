const SEQUENCES = [
  ['workflow_template_categories', 'workflow_template_categories_id_seq'],
  ['number_templates', 'number_templates_id_seq'],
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
