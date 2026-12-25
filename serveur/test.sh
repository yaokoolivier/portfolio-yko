#!/bin/bash
# Test complet sur une copie privée (rien n'est mis en ligne). Lancer : bash test.sh
cd "$(dirname "$0")" || exit 1;printf 'ADMIN_EMAIL=test@exemple.test\nADMIN_MOTDEPASSE=mot-de-passe-de-test\n' > .dev.vars
export WRANGLER_SEND_METRICS=false
BASE=$(mktemp -d)
npx wrangler d1 execute portfolio --local --persist-to "$BASE" --file=schema.sql >/dev/null 2>&1
setsid npx wrangler dev --persist-to "$BASE" --port 8799 --ip 127.0.0.1 > /tmp/wrangler.log 2>&1 & P=$!
B=http://127.0.0.1:8799; J="$BASE/cookies"; trap 'kill -- -$P 2>/dev/null' EXIT; for i in $(seq 60); do curl -m 20 -s --noproxy '*' $B/admin/connexion >/dev/null && break; sleep 1; done
c(){ curl -m 20 -s --noproxy '*' -o /tmp/r -w '%{http_code}' -b $J -c $J "$@"; }
v(){ [ "$2" = "$3" ] && echo "OK    $1" || echo "ECHEC $1 (attendu $3, reçu $2)"; }
O="Origin: $B"
v "page d'accueil" $(c $B/) 200
v "back-office fermé sans connexion" $(c $B/admin) 303
v "export fermé sans connexion" $(c $B/admin/export.csv) 303
v "commande reçue" $(c -H "$O" -d 'page=commande-0&prenom=%3Cscript%3Ex%3C%2Fscript%3E&nomc=%3D1%2B1&wa=0100000000' $B/api/commande) 200
v "commande incomplète refusée" $(c -H "$O" -d 'page=commande-0' $B/api/commande) 400
v "envoi venant d'un autre site refusé" $(c -H 'Origin: https://autre.test' -d 'nom=a&message=b' $B/api/contact) 403
v "message reçu" $(c -H "$O" -d 'nom=Test&message=Bonjour&email=a%40b.test' $B/api/contact) 200
v "mauvais mot de passe" $(c -H "$O" -d 'email=test@exemple.test&motdepasse=faux' $B/admin/connexion) 401
v "bonne connexion" $(c -H "$O" -d 'email=test@exemple.test&motdepasse=mot-de-passe-de-test' $B/admin/connexion) 303
# Le cookie « Secure » n'est pas renvoyé par curl en http : on le repasse à la main.
S=$(awk '/session/{print $7}' $J); J2="Cookie: session=$S"
v "liste des commandes" $(c -H "$J2" $B/admin/commandes) 200
v "code saisi par un visiteur neutralisé" $(grep -c '<script>' /tmp/r) 0
v "statut changé" $(c -H "$J2" -H "$O" -d 'id=1&statut=Pay%C3%A9e' $B/admin/commandes/statut) 303
v "export Excel" $(c -H "$J2" $B/admin/export.csv) 200
v "formule neutralisée" $(grep -c "\"'=1+1\"" /tmp/r) 1
v "messages" $(c -H "$J2" $B/admin/messages) 200
v "suppression" $(c -H "$J2" -H "$O" -d 'id=1' $B/admin/messages/supprimer) 303
UA="Mozilla/5.0 (iPhone; Mobile)"
v "création d'un lien suivi" $(c -H "$J2" -H "$O" -d 'nom=Candidature+Test' $B/admin/liens) 303
c -H "$J2" $B/admin >/dev/null; CODE=$(grep -o '?s=[a-f0-9]*' /tmp/r | head -1)
curl -m 20 -s --noproxy '*' -o /dev/null -A "$UA" "$B/$CODE"
curl -m 20 -s --noproxy '*' -o /dev/null -A "$UA" $B/CV-YAO-Koffi-Olivier.pdf
curl -m 20 -s --noproxy '*' -o /dev/null -A "Googlebot" $B/services
curl -m 20 -s --noproxy '*' -o /dev/null -A "$UA" -b 'moi=1' $B/parcours
v "clic WhatsApp compté" $(curl -m 20 -s --noproxy "*" -o /dev/null -w "%{http_code}" -A "$UA" -H "$O" -d 'type=WhatsApp' $B/api/clic) 204
sleep 2
v "page des visites" $(c -H "$J2" $B/admin) 200
v "lien suivi ouvert" $(grep -c '1 page(s) ouverte' /tmp/r) 1
v "1 page vue (robot et propriétaire ignorés)" $(grep -c '<b>1</b>pages vues' /tmp/r) 1
v "1 ouverture du CV" $(grep -c '<b>1</b>ouvertures' /tmp/r) 1
v "clic visible" $(grep -c '<td>WhatsApp</td>' /tmp/r) 1
cp /tmp/r /tmp/visites.html
v "déconnexion" $(c -H "$J2" -H "$O" -X POST $B/admin/deconnexion) 303
v "accès refermé après déconnexion" $(c -H "$J2" $B/admin) 303
for i in 1 2 3 4 5; do R=$(c -H "$O" -d 'email=x@x.test&motdepasse=faux' $B/admin/connexion); done
v "blocage après trop d'essais" $R 429
# .dev.vars ne contient que le mot de passe d'essai ; il reste hors du zip.
