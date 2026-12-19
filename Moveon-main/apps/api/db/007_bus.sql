-- Bus seat layouts. Seat inventory stays in `seats`; a layout only says where each label sits.
CREATE TABLE bus_layouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id UUID NOT NULL REFERENCES bus_operators(id),
  name TEXT NOT NULL,
  cells JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (operator_id, name)
);
ALTER TABLE listings ADD COLUMN layout_id UUID REFERENCES bus_layouts(id);
