CREATE TABLE pool_closures (
    venue_id text NOT NULL REFERENCES venues(id),
    closed_on date NOT NULL,
    reason text NOT NULL CHECK (reason IN ('maintenance','cleaning','repair')),
    PRIMARY KEY (venue_id,closed_on)
);
