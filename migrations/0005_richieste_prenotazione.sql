-- Prenotazione su richiesta: l'ospite invia una richiesta ('request'), i proprietari la approvano
-- ('approved', da pagare entro la scadenza) o la rifiutano ('declined'). Il CHECK di SQLite non si
-- può modificare: la tabella va ricostruita. 'hold' resta valido per le righe del vecchio flusso.
-- origin dice com'è nata la riga: 'request' = richiesta da approvare, 'hold' = vecchio pagamento immediato.
-- Le righe esistenti restano 'hold': così una vecchia riga 'expired' (es. sessione Stripe mai creata) non
-- può essere scambiata per una richiesta scaduta senza risposta e riaperta dall'admin.
CREATE TABLE bookings_new (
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
  status           TEXT NOT NULL CHECK (status IN ('hold','request','approved','paid','declined','cancelled','expired')),
  stripe_session_id TEXT,
  hold_expires_at  INTEGER,       -- epoch ms: fino a quando la riga occupa il calendario (richiesta: 48 h; approvata: scadenza del pagamento)
  created_at       INTEGER NOT NULL,
  decided_at       INTEGER,       -- epoch ms dell'approvazione o del rifiuto
  origin           TEXT NOT NULL DEFAULT 'hold' CHECK (origin IN ('hold','request'))
);

INSERT INTO bookings_new (id, property_id, check_in, check_out, adults, children, guest_name, guest_email, guest_phone, notes, lang, total, breakdown, status, stripe_session_id, hold_expires_at, created_at)
SELECT id, property_id, check_in, check_out, adults, children, guest_name, guest_email, guest_phone, notes, lang, total, breakdown, status, stripe_session_id, hold_expires_at, created_at
FROM bookings;

DROP TABLE bookings;
ALTER TABLE bookings_new RENAME TO bookings;

CREATE INDEX idx_bookings_prop ON bookings(property_id, status, check_in, check_out);
CREATE UNIQUE INDEX idx_bookings_session ON bookings(stripe_session_id);
