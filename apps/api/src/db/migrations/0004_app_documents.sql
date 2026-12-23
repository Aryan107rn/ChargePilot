-- Durable per-user and per-browser data for serverless instances.
CREATE TABLE IF NOT EXISTS chargepilot_documents (
  owner_key TEXT NOT NULL,
  collection TEXT NOT NULL,
  document_id TEXT NOT NULL,
  document JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_key, collection, document_id)
);
ALTER TABLE chargepilot_documents ENABLE ROW LEVEL SECURITY;
