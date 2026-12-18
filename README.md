# Genio a quadretti

Gioco di allenamento e ripasso per ragazzi dai 10 anni in su: dieci classi con esami, 76 giochi di 12 materie, album di figurine, missioni del giorno, quaderni per fratelli e sorelle e Area genitori.

**Si gioca qui:** https://marco-kear.github.io/Genio-a-quadretti/

## Com'è fatto

- `index.html` è il gioco, `dati.js` contiene domande e contenuti: non c'è nulla da compilare.
- Progressi, quaderni e impostazioni restano sul dispositivo (localStorage). Non ci sono account.
- La pubblicazione avviene dal ramo `gh-pages`, tenuto uguale a `main`.

## Versione pubblicata

Questa è la versione per lo store: in `index.html` gli acquisti simulati sono spenti (`DEMO=false`). Dal browser si gioca la prova gratuita di 14 giorni; gli acquisti esistono solo nell'app installata dal Play Store.

## Server dei pagamenti

`supabase/functions/genio-acquisti/` è la funzione che verifica e conferma gli acquisti di Google Play. Gira nel progetto Supabase «trio» (`bghnsvjloiplduppphxx`) e non conserva nulla.

- Indirizzo: `https://bghnsvjloiplduppphxx.supabase.co/functions/v1/genio-acquisti` (è `STORE_BACKEND` in `index.html`).
- Accetta richieste solo dagli indirizzi del gioco: `genio.nyumbamalaika.com`, `www.nyumbamalaika.com`, `nyumbamalaika.com` e `marco-kear.github.io`.
- Finché nei segreti del progetto manca `GOOGLE_SERVICE_ACCOUNT_JSON`, risponde «server non ancora collegato a Google Play».
