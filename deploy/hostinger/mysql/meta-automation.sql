
-- Durable Meta lead intake and outbound work. No tokens or raw form answers.
CREATE TABLE IF NOT EXISTS ihe_meta_jobs (
 id CHAR(36) PRIMARY KEY, kind VARCHAR(32) NOT NULL, meta_id VARCHAR(80) NOT NULL,
 page_id VARCHAR(80) NOT NULL, form_id VARCHAR(80) NOT NULL, account_id VARCHAR(80) NOT NULL,
 lead_id CHAR(36), campaign_ref VARCHAR(80), ad_ref VARCHAR(80), ad_name VARCHAR(300), timeline VARCHAR(500),
 phone_hash CHAR(64), consent TINYINT NOT NULL DEFAULT 0, segment VARCHAR(20), event_time BIGINT,
 state VARCHAR(20) NOT NULL DEFAULT 'waiting', attempts INT NOT NULL DEFAULT 0, reason VARCHAR(64),
 due_at DATETIME(6) NOT NULL, lease CHAR(36), receipt VARCHAR(255),
 created_at DATETIME(6) NOT NULL, updated_at DATETIME(6) NOT NULL,
 UNIQUE KEY meta_once(kind,meta_id), KEY meta_due(state,due_at), KEY meta_stage(kind,state,lead_id),
 KEY meta_receipt(receipt), KEY meta_recent(updated_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_meta_stop (
 phone VARCHAR(16) PRIMARY KEY, stopped_at DATETIME(6) NOT NULL
) ENGINE=InnoDB;
