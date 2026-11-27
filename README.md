# Agenda CAPES

Calendrier partagé du groupe : cours, révisions, écrits et oraux blancs, épreuves.
Vue mois, semaine et jour (heure par heure), week-ends banalisés, liste « À préparer »
avant chaque révision, compte à rebours jusqu'à la prochaine épreuve, export `.ics`.

- Le site est hébergé par **GitHub Pages**.
- Les séances sont enregistrées dans **Supabase** (PostgreSQL), protégées par un **code de groupe**.

## Utilisation

Ouvrir le site, taper son prénom et le code du groupe. C'est tout : pas de compte à créer.
Le calendrier se met à jour tout seul toutes les 30 secondes.

## Installation (une seule fois)

1. **Supabase** : créer un projet, puis *SQL Editor > New query*. Coller `supabase.sql`,
   remplacer `CHANGEZ-MOI` par le code du groupe, et cliquer sur *Run*.
2. **Clés** : dans *Project Settings > API*, recopier l'URL du projet et la clé
   *anon* (ou *publishable*) dans `config.js`. Ces deux valeurs sont faites pour être publiques.
3. **GitHub Pages** : *Settings > Pages > Deploy from a branch*, branche `main`, dossier `/ (root)`.

Pour changer le code du groupe : relancer seulement la partie 3 de `supabase.sql` avec le nouveau code.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `style.css`, `app.js` | Le site |
| `config.js` | Adresse et clé publique de Supabase |
| `supabase.sql` | Tables, fonctions protégées par le code, emploi du temps importé d'ADE |
