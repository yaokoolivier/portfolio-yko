-- Les tableaux de la base de données. Un tableau = une liste, une ligne = un élément.
CREATE TABLE IF NOT EXISTS commandes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cree_le TEXT NOT NULL DEFAULT (datetime('now')),
  livre TEXT NOT NULL, prenom TEXT NOT NULL, nom TEXT, whatsapp TEXT NOT NULL, email TEXT, ville TEXT,
  statut TEXT NOT NULL DEFAULT 'Nouvelle'
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cree_le TEXT NOT NULL DEFAULT (datetime('now')),
  nom TEXT NOT NULL, entreprise TEXT, email TEXT, tel TEXT, besoin TEXT, budget TEXT, message TEXT NOT NULL,
  statut TEXT NOT NULL DEFAULT 'À traiter'
);
-- Connexions ouvertes au back-office (on ne garde qu'une empreinte du jeton).
CREATE TABLE IF NOT EXISTS sessions (empreinte TEXT PRIMARY KEY, expire INTEGER NOT NULL);
-- Sert à bloquer les essais répétés (mot de passe, envois en rafale).
CREATE TABLE IF NOT EXISTS essais (cle TEXT NOT NULL, quand INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS essais_cle ON essais (cle, quand);
-- Statistiques : aucune adresse IP n'est gardée, seulement une empreinte qui change chaque jour.
CREATE TABLE IF NOT EXISTS visites (
  quand TEXT NOT NULL DEFAULT (datetime('now')),
  type TEXT NOT NULL, page TEXT NOT NULL, source TEXT, appareil TEXT, visiteur TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS visites_quand ON visites (quand);
CREATE TABLE IF NOT EXISTS sels (jour TEXT PRIMARY KEY, sel TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS liens (code TEXT PRIMARY KEY, nom TEXT NOT NULL, cree_le TEXT NOT NULL DEFAULT (datetime('now')));
-- Paiements en ligne des livres (Paystack). La « référence » secrète sert aussi de lien de téléchargement.
CREATE TABLE IF NOT EXISTS paiements (
  reference TEXT PRIMARY KEY, commande INTEGER NOT NULL, livre TEXT NOT NULL, montant INTEGER NOT NULL,
  essai INTEGER NOT NULL DEFAULT 0, paye_le TEXT, telechargements INTEGER NOT NULL DEFAULT 0
);
-- Codes promo : « livre » vide = tous les livres, « fin » vide = sans date limite, « max » à 0 = sans limite.
CREATE TABLE IF NOT EXISTS codes (
  code TEXT PRIMARY KEY, pourcent INTEGER NOT NULL, livre TEXT NOT NULL DEFAULT '', fin TEXT NOT NULL DEFAULT '',
  max INTEGER NOT NULL DEFAULT 0, actif INTEGER NOT NULL DEFAULT 1, cree_le TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS codes_utilises (reference TEXT PRIMARY KEY, code TEXT NOT NULL);
-- Acheteurs qui ont coché « mon prénom peut apparaître sur la page Livres ».
CREATE TABLE IF NOT EXISTS accords_affichage (reference TEXT PRIMARY KEY);
-- Achats dont le vendeur a autorisé l'affichage (en plus de l'accord de l'acheteur).
CREATE TABLE IF NOT EXISTS bulles_autorisees (reference TEXT PRIMARY KEY);
-- Résumé et prix des livres choisis dans le back-office.
CREATE TABLE IF NOT EXISTS reglages_livres (livre TEXT PRIMARY KEY, prix INTEGER NOT NULL, resume_fr TEXT NOT NULL, resume_en TEXT NOT NULL);
