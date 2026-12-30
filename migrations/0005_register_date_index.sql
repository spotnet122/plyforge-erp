-- Indexed date ordering/range scan for bounded search-register pages.
-- Partial index: all other accounting/operational rows are unaffected.
CREATE INDEX IF NOT EXISTS idx_factory_records_register_date
  ON factory_records(collection, (CASE WHEN collection='ceoActions' THEN COALESCE(json_extract(data_json,'$.dueDate'),'') ELSE COALESCE(json_extract(data_json,'$.date'),'') END) DESC, sort_index ASC, record_id ASC)
  WHERE collection IN ('purchaseBills','contractJobs','ceoActions','bills');
