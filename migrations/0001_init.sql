-- Schema iniziale: proprietà, listino, date bloccate, prenotazioni
CREATE TABLE properties (
  id                  INTEGER PRIMARY KEY,
  slug                TEXT NOT NULL UNIQUE,
  name                TEXT NOT NULL,
  max_guests          INTEGER NOT NULL,
  base_price          INTEGER NOT NULL,          -- centesimi/notte, fallback se nessun periodo copre la data
  cleaning_fee        INTEGER NOT NULL DEFAULT 0, -- centesimi a soggiorno
  min_nights_default  INTEGER NOT NULL DEFAULT 2,
  tourist_tax_per_night INTEGER NOT NULL DEFAULT 0, -- centesimi per ospite adulto per notte
  tourist_tax_max_nights INTEGER NOT NULL DEFAULT 7,
  ical_airbnb_url     TEXT,
  ical_booking_url    TEXT,
  cin                 TEXT
);

CREATE TABLE rate_periods (
  id            INTEGER PRIMARY KEY,
  property_id   INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  label         TEXT,
  date_from     TEXT NOT NULL, -- YYYY-MM-DD incluso
  date_to       TEXT NOT NULL, -- YYYY-MM-DD incluso
  nightly_price INTEGER NOT NULL,
  weekend_price INTEGER,       -- ven/sab, opzionale
  min_nights    INTEGER
);
CREATE INDEX idx_rates_prop ON rate_periods(property_id, date_from, date_to);

-- Notti occupate (una riga per notte). source: airbnb|booking|manual
CREATE TABLE blocked_dates (
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  night       TEXT NOT NULL,
  source      TEXT NOT NULL,
  uid         TEXT,
  PRIMARY KEY (property_id, night, source)
);

CREATE TABLE bookings (
  id               TEXT PRIMARY KEY,
  property_id      INTEGER NOT NULL REFERENCES properties(id),
  check_in         TEXT NOT NULL,
  check_out        TEXT NOT NULL,
  adults           INTEGER NOT NULL,
  children         INTEGER NOT NULL DEFAULT 0,
  guest_name       TEXT NOT NULL,
  guest_email      TEXT NOT NULL,
  guest_phone      TEXT,
  notes            TEXT,
  lang             TEXT NOT NULL DEFAULT 'it',
  total            INTEGER NOT NULL,
  breakdown        TEXT NOT NULL, -- JSON del preventivo
  status           TEXT NOT NULL CHECK (status IN ('hold','paid','cancelled','expired')),
  stripe_session_id TEXT,
  hold_expires_at  INTEGER,       -- epoch ms
  created_at       INTEGER NOT NULL
);
CREATE INDEX idx_bookings_prop ON bookings(property_id, status, check_in, check_out);
CREATE UNIQUE INDEX idx_bookings_session ON bookings(stripe_session_id);

-- Seed (prezzi PLACEHOLDER da sostituire dal pannello admin)
INSERT INTO properties (id, slug, name, max_guests, base_price, cleaning_fee, min_nights_default, tourist_tax_per_night, tourist_tax_max_nights)
VALUES
  (1, 'villa-franca', 'Villa Franca', 6, 35000, 12000, 3, 0, 0),
  (2, 'tigullio',     'Casa Tigullio', 4, 22000,  8000, 2, 200, 7);

INSERT INTO rate_periods (property_id, label, date_from, date_to, nightly_price, weekend_price, min_nights) VALUES
  (1, 'Alta stagione 2027', '2027-06-15', '2027-09-15', 52000, NULL, 5),
  (1, 'Media stagione 2027', '2027-04-01', '2027-06-14', 39000, 43000, 3),
  (2, 'Alta stagione 2027', '2027-06-15', '2027-09-15', 32000, NULL, 4),
  (2, 'Media stagione 2027', '2027-04-01', '2027-06-14', 24000, 27000, 2);
