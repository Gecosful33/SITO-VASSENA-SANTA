-- Nuovo nome della casa di Santa Margherita e CIN (Codice Identificativo Nazionale) di entrambe le case.
UPDATE properties SET name = 'Fiori del Tigullio', cin = 'IT010054C2L9NEVZW5' WHERE slug = 'tigullio';
UPDATE properties SET cin = 'IT097060C2ZITYRFO7' WHERE slug = 'villa-franca';
UPDATE properties SET max_guests = 6 WHERE slug = 'tigullio';
