CREATE TABLE IF NOT EXISTS dm_payment_links (
 id TEXT PRIMARY KEY,
 invoice_id TEXT REFERENCES dm_invoices(id),
 reference TEXT NOT NULL,
 purpose TEXT NOT NULL,
 description TEXT NOT NULL,
 amount_zar INTEGER NOT NULL CHECK(amount_zar > 0),
 currency TEXT NOT NULL DEFAULT 'ZAR' CHECK(currency='ZAR'),
 external_transaction_id TEXT NOT NULL UNIQUE,
 paylink_id TEXT UNIQUE,
 paylink_url TEXT,
 status TEXT NOT NULL DEFAULT 'REQUESTING' CHECK(status IN ('REQUESTING','LINK_CREATED','PAYMENT_REPORTED','FAILED','PAID','ERROR','CANCELLED')),
 callback_received_at TEXT,
 callback_payload_json TEXT CHECK(callback_payload_json IS NULL OR json_valid(callback_payload_json)),
 error_message TEXT,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS dm_payment_links_invoice_idx ON dm_payment_links(invoice_id,status);
CREATE INDEX IF NOT EXISTS dm_payment_links_status_idx ON dm_payment_links(status,created_at);
