-- Collegamento con l'app «Calendario case» (repo Vassena---Santa), che legge i portali Krossbooking
-- dei gestori e spinge le notti occupate su POST /api/sync/casecal.

-- Id della casa nell'app (properties.toml): serve ad abbinare il payload alla proprietà del sito.
ALTER TABLE properties ADD COLUMN casecal_id TEXT;
UPDATE properties SET casecal_id = 'santa'   WHERE slug = 'tigullio';
UPDATE properties SET casecal_id = 'vassena' WHERE slug = 'villa-franca';

-- Ultima sincronizzazione riuscita per proprietà e fonte ('krossbooking' | 'famiglia').
-- Le notti stanno in blocked_dates con la stessa source.
CREATE TABLE sync_state (
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  source      TEXT NOT NULL,
  synced_at   INTEGER NOT NULL, -- epoch ms: quando il sito ha ricevuto i dati
  fetched_at  TEXT,             -- quando l'app ha letto il portale (ISO 8601), se comunicato
  nights      INTEGER NOT NULL, -- notti future salvate
  covered_to  TEXT,             -- fine (esclusa) della finestra letta sul portale: oltre non si sa nulla
  PRIMARY KEY (property_id, source)
);
