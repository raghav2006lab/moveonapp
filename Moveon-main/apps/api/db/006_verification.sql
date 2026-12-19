-- Verification review workflow (documents -> staff review -> role granted)
-- Uploading documents NEVER grants a role. Only a staff decision on a verification request does.
CREATE TABLE verification_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  role role_type NOT NULL,
  vehicle_id UUID REFERENCES vehicles(id),
  status verification_status NOT NULL DEFAULT 'PENDING',
  reviewed_by UUID REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  decision_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- One open request per user + role.
CREATE UNIQUE INDEX uq_one_pending_request ON verification_requests (user_id, role) WHERE status = 'PENDING';
CREATE INDEX idx_vreq_status ON verification_requests (status, created_at);

-- Which documents a request was decided on (a verified ID can be reused across roles).
CREATE TABLE verification_request_documents (
  request_id UUID NOT NULL REFERENCES verification_requests(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES documents(id),
  PRIMARY KEY (request_id, document_id)
);

ALTER TABLE documents
  ADD COLUMN content_type TEXT,
  ADD COLUMN size_bytes INT,
  ADD COLUMN reviewed_at TIMESTAMPTZ;
CREATE INDEX idx_documents_user ON documents (user_id, doc_type, created_at DESC);
