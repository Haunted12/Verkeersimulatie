# Verkeersimulatie — Kruispunt Station Sneek

De pagina toont het kruispunt bij Station Sneek. De backend van je klasgenoot blijft dezelfde HTTP-berichten sturen; die afspraak is niet veranderd.

## Open dag

Op de laptop die aan de beamer hangt:

```bash
npm install
npm run build
node server.js
```

Open daarna `http://localhost:5501/`.

Die server luistert op poort **5501**. De klasgenoot post daar nog steeds naartoe (`POST /data` of `POST /post`). De pagina leest `GET /data` en post zelf naar `http://172.16.49.21:8000/post` én naar `/post`.

- **3D** is de standaardweergave. **2D** zet de Phaser-kaart terug.
- **Volledig scherm** vult de beamer.
- **Presentatie** verbergt de teller Deaths. Zonder die knop blijft de teller zichtbaar.
- De camera draait vanzelf na 20 seconden rust (attract). Aanraken stopt dat. De knoppen Overzicht, Detail, West, Oost, Zuid, Spoor en Boven zetten een vast standpunt.
- `?present=1` start meteen in presentatiemodus.

## Ontwikkelen

Terminal 1, de state-broker:

```bash
node server.js
```

Terminal 2:

```bash
npm install
npm run dev
```

Open `http://localhost:5173/`. Vite stuurt `/data` en `/post` ongewijzigd door naar poort 5501.

## Demo zonder backend

Zonder backend tekent de pagina het kruispunt wel. Lichten blijven rood tot er een bericht binnenkomt. Auto's en fietsen blijven spawnen.

Alleen als de backend van je klasgenoot **niet** draait:

```bash
node demo-poster.mjs
```

Dit script start niet vanzelf. Het post dezelfde JSON naar `http://127.0.0.1:5501/post` (lichten per id, spoorboom open/dicht, een trein). Per id is er maar één groen licht, en de spoorboom gaat dicht voordat de trein komt. Zet het uit zodra de echte backend meedoet, anders overschrijven ze dezelfde ids.

Botsingen zijn een aparte optie. Die zet af en toe kruisende groene lichten aan, en stuurt een trein terwijl de spoorboom open blijft:

```bash
node demo-poster.mjs --chaos
```

Ook dat gebruikt alleen de bestaande berichttypes. De pagina zelf start dit niet.
