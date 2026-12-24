CREATE TABLE school_branding (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  content_type text NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp')),
  data bytea NOT NULL CHECK (octet_length(data) > 0 AND octet_length(data) <= 2097152),
  sha256 text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
