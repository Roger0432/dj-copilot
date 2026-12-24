# DJ Copilot

Mesclador web privat en català per a l’acompanyant del cotxe. Els fitxers, l’anàlisi i la reproducció es mantenen al servidor propi i al navegador.

## Biblioteca al núvol

Obre la [Biblioteca](https://dj-copilot-two.vercel.app/biblioteca), introdueix la contrasenya i prem **Puja música**. Tria **Puja fitxers** o **Puja carpeta**. Mantén la pestanya oberta fins que acabi la importació. El navegador puja els fitxers d’àudio seleccionats un a un. Només s’admeten MP3, WAV i FLAC de 12 segons a 15 minuts, mono o estèreo, de fins a 100 MiB per fitxer. Comprova l’ús de Vercel Blob abans d’importar una col·lecció gran. Tornar a pujar una pista en crea una còpia.

- **Per eliminar** al mòbil, toca els tres punts de la cançó i tria **Elimina de la biblioteca**. A l’ordinador prem la paperera. Revisa la selecció abans de confirmar. L’eliminació al núvol és definitiva i també treu la pista de la cua. La creu del mesclador només la treu de la cua.
- **Per editar**, toca el títol, modifica el títol, l’artista o la carpeta i desa els canvis. Aquests noms són metadades de la biblioteca. Els fitxers originals de l’ordinador conserven el nom.
- **Per organitzar**, marca les caselles de les pistes i prem **Mou**. Pots triar una carpeta, crear-ne una de nova o deixar-les sense carpeta. També pots crear una carpeta amb el botó de carpeta amb el signe més i reanomenar-la amb el llapis del costat del nom. Les carpetes virtuals són d’un sol nivell i desapareixen quan queden buides.
- **Artistes i estils** es generen a partir de les metadades. Les fotos d’artista provenen de Deezer. L’estil s’obté d’iTunes o s’estima a partir de les cançons del mateix artista amb BPM propers. El pots corregir a **Edita la cançó**. Dins d’una carpeta personal, **Afegeix cançons** mou les pistes seleccionades i **Elimina carpeta** conserva les cançons a la biblioteca.
- **Per mesclar**, toca el signe més per afegir una cançó a la cua o la portada per reproduir-la. Amb les caselles també pots afegir diverses pistes en l’ordre de la llista. Torna amb **Mesclador** sense interrompre la música.

La biblioteca del núvol és independent de la carpeta local. La branca `main` del repositori privat es desplega automàticament a Vercel. Els fitxers i les metadades viuen a Vercel Blob privat a París. Cada pujada rep un identificador i un permís temporal limitat a un objecte. La funció Python `api/analyze.py` reutilitza el detector local. La reproducció obté un enllaç temporal de cinc minuts. La sessió dura set dies.

La contrasenya original està a `data/access.txt` de l’ordinador de configuració, fora de Git. Desa-la al teu gestor de contrasenyes. Utilitza una clau aleatòria llarga. Per canviar-la, actualitza `DJ_PASSWORD_HASH` amb el SHA-256 hexadecimal de la clau nova sense salt de línia i torna a desplegar producció. No publiquis aquest valor ni `BLOB_READ_WRITE_TOKEN`. Les previsualitzacions queden sense inici de sessió habilitat.

## Cua i transicions

Toca la portada per reproduir ara, el títol per afegir a la cua o la icona de la dreta per posar la pista a continuació. Prem **/** per cercar, **Retorn** per afegir el primer resultat disponible o **Maj + Retorn** per posar-lo primer. **Carpetes** permet afegir una carpeta sencera.

El DJ completa la cua automàticament amb fins a tres pistes pendents. Tria cada pista segons la precedent, tenint en compte el tempo, la tonalitat, l’energia i la presència de veu. Les pistes que demanes passen davant de les marcades amb **DJ**. El botó **Manual** controla el moment de la mescla.

A **Efectes** ajusta el filtre, els greus, l’eco i la pulsació dels dos canals. **Reinicia** neutralitza aquests quatre controls. Les entrades sincronitzades adapten el tempo mantenint el to mitjançant solapament de fragments semblants (WSOLA).

Per trobar les portades, el navegador consulta iTunes amb el títol i l’artista de les pistes visibles. Desa l’adreça de la imatge al dispositiu fins a 30 dies. Les demos i les pistes sense coincidència mostren una il·lustració. Els fitxers d’àudio es mantenen privats.

Amb **Automàtica** activada, només cal prémer reproduir i tenir una pista a la cua. La targeta indica el moment previst dins la pista actual i explica la tria. El motor calcula una proposta per a cada parella amb regles sobre els BPM, la tonalitat Camelot, l’energia, les seccions i els silencis. Pot triar una mescla suau, eco, frenada o una entrada directa al drop. Aquesta darrera opció salta l’inici de la pista entrant.

Tria un sol tipus de transició o deixa **DJ automàtic**. El motor calcula la durada. **Mescla al següent compàs** avança la mescla sense esperar el punt previst. Desactiva l’interruptor per passar a **Manual**. Durant la mescla pots posar en pausa les dues pistes i afegir propostes a la cua.

Als mòbils compatibles, Media Session publica títol, artista, portada i controls del sistema. El navegador decideix si mostra la notificació.

## Veu i efectes

En pujar pistes des de l’ordinador, el navegador executa Discogs-EffNet i el classificador Voice/Instrumental de l’MTG amb ONNX Runtime Web. L’ordinador estima la presència de veu cada dos segons i envia les puntuacions a `POST /api/enrich`. El servidor continua calculant el tempo, la tonalitat i les seccions. Els pesos es distribueixen amb la [llicència dels models](frontend/public/models/LICENSE.txt) per a ús no comercial.

Comprova el recompte de veu a la Biblioteca. Si s’interromp el procés, obre **Analitza les pendents** des de l’ordinador. Es descarregaran les pistes pendents i es desaran els resultats una a una. També pots executar el lot amb Python 3.12 des de l’arrel del projecte amb la contrasenya a `data/access.txt` i les dependències de `desktop/requirements.txt` instal·lades en un entorn separat.

```powershell
python desktop/analyze.py
```

El mòbil només necessita l’àudio i les metadades per mesclar. Compara diverses entrades i sortides i penalitza les coincidències de veu durant la mescla. Aquest càlcul es fa per al moment previst de la transició automàtica. Si avances la mescla, la veu pot coincidir en un altre punt.

El DJ varia els efectes cada vuit compassos i als canvis de secció. Alterna filtres, ecos i pulsacions segons l’energia. Si detecta veu prominent, limita l’efecte a un filtre suau.

Cada pestanya recorda les sis últimes transicions completades durant la sessió. **Esborra** neteja aquesta memòria sense modificar les cançons. Els salts de pista no compten com a mescles.

## Lletra en directe

Prem **Lletra** sota el reproductor. La línia activa segueix el rellotge d’àudio i la velocitat real dels reproductors. El títol, la portada i la lletra canvien quan comença a sonar la pista entrant. **Importa LRC** permet desar marques de temps de la forma `[01:23.45]` amb la lletra pròpia. La lletra es desa amb la pista i només es demana en obrir el panell.

L’anàlisi de veu durant la pujada estima quan hi ha veu. Per transcriure pistes pendents des d’aquest ordinador, executa `.\transcriu.ps1` des de l’arrel. En una altra instal·lació, instal·la les dependències de `desktop/requirements.txt` i executa `python desktop/lyrics.py`. Cal la contrasenya de la biblioteca a `data/access.txt`. El primer ús descarrega Whisper base. El PC processa l’àudio de la biblioteca en local i envia les línies i els temps al servidor privat. No substitueix els LRC. Pot ometre fragments o confondre paraules. Si hi ha menys de tres línies útils, no publica la transcripció.

Les transcripcions del lot es conserven localment a `data/lyrics/`, fora de Git. Si s’atura el procés, torna a executar-lo per reprendre’l. Eliminar una pista del núvol no esborra aquesta còpia de text del PC.

## Prova ràpida en local

En aquest ordinador, si el servidor està aturat, executa `.\start.ps1` des de l’arrel i obre [DJ Copilot](http://127.0.0.1:8086). La instal·lació local aprofita Python 3.12 gestionat per uv i les dependències de `.tools/packages`.

A [la biblioteca local](http://127.0.0.1:8086/biblioteca) només es poden modificar pistes des del mateix ordinador servidor. En eliminar una pista local, es mou a `data/trash/` juntament amb un `info.json` que indica la ubicació original. La biblioteca local i la del núvol són independents.

1. Prem ▶ i escolta la pista actual. Pots tocar la forma d’ona o els noms de les seccions per saltar-hi.
2. Tria una pista des de **Biblioteca**. Puja-la amb la fletxa fins al primer lloc de la cua o prem **Ordre intel·ligent** per combinar proximitat de tempo i compatibilitat Camelot.
3. Deixa que el mesclador faci la transició o tria un estil. Per avançar-la, prem **Mescla al següent compàs**.
4. Durant la mescla pots posar en pausa tots dos reproductors. La pista entrant recupera el tempo original durant un compàs.

Copia fitxers complets MP3, WAV o FLAC de 12 segons o més a `music/`. El nom recomanat és `Artista - Títol.flac`. El servidor comprova la carpeta cada cinc segons i la biblioteca es refresca cada vuit segons. La primera anàlisi pot trigar. Els errors queden registrats fins que es modifica el fitxer. La cua és temporal. En carregar la pàgina es prepara la primera pista disponible i el DJ omple la cua. Pots retirar les demos movent la carpeta `music/demo/` fora de `music/`.

## Instal·lació des de zero

Calen Python 3.12 i Node.js 24 amb npm. En PowerShell, des d’una còpia nova del projecte amb Python al PATH, executa

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe -m backend.demo
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
.\start.ps1
```

El pas de les demos és opcional. En altres sistemes, amb l’entorn activat i el frontend compilat, executa `python -m uvicorn backend.main:app --port 8086`. Per desenvolupar, executa el backend al port 8000 i `npm run dev` dins de `frontend/`.

Per provar-ho al mòbil dins d’una xarxa privada de confiança, inicia una altra instància amb el servidor anterior aturat, `.\start.ps1 -BindAddress 0.0.0.0`, i obre `http://IP_DEL_PC:8086` al mòbil. Aquesta opció escolta a totes les interfícies i qualsevol dispositiu amb accés al port pot llegir la música. No hi ha autenticació ni HTTPS. Mantén el port fora d’Internet.

## Estructura i stack

| Ruta | Responsabilitat |
| --- | --- |
| backend/main.py | FastAPI 0.168.4, Uvicorn 0.58.0, SQLite, fil d’anàlisi i HTTP Range amb FileResponse |
| backend/analysis.py | SoundFile 0.14.0, NumPy 2.5.5 i SciPy 1.18.1 per al processament de senyal |
| backend/demo.py | Generació local de sis pistes sintètiques originals amb tempo conegut |
| music/ | Àudio privat, exclòs del control de versions |
| data/ | SQLite, registres i captures de prova locals |
| frontend/src/main.tsx | React 19.3.1, TypeScript 5.9.3 i Vite 7.3.8, biblioteca i cua |
| frontend/src/audio.ts | Web Audio API, dos reproductors, EQ de tres bandes, eco i ordre Camelot |
| frontend/src/Cover.tsx i style.css | Portades SVG generades, disseny adaptable i tipografia local |

`GET /api/tracks` retorna les metadades i les posicions en segons de cada temps, compàs i secció. `GET /api/audio/{id}` serveix el fitxer original. El navegador descodifica les pistes senceres en AudioBuffer abans de programar les fonts i els paràmetres amb AudioContext.currentTime. La memòria necessària augmenta amb la durada, la freqüència de mostreig i el nombre de canals.

## Validació

Amb el servidor en marxa, les sis demos analitzades i sense altres pistes, executa `python -m unittest backend.test_demo` amb les dependències instal·lades. Dins de `frontend/`, executa `npx playwright install chromium` i `npm test`. La prova comprova la cua, la pausa i el canvi de títol en els quatre estils, i desa captures de mòbil i escriptori. La prova addicional de cua simula gestos tàctils i comprova amb tons sintètics que sonen les dues pistes previstes i que la pista retirada no hi intervé. També compta els blocs silenciosos de la sortida del mesclador. La prova dels quatre estils registra les estadístiques de sortida del navegador si estan disponibles. Aquestes proves no mesuren la qualitat perceptiva del so.

## Límits de la primera versió

- El detector estima un tempo constant, aproximadament entre 80 i 176 BPM, amb flux espectral i autocorrelació. Assumeix 4/4. Les seccions es calculen per canvis d’energia i la tonalitat per perfils cromàtics. La detecció neuronal de veu és aproximada i no separa les veus de la base instrumental.
- Cal carregar la pista entrant abans de la mescla. Si queda poc temps el motor escurça la transició. Si el canvi de velocitat superaria el 8 %, manté el tempo original i prioritza evitar una distorsió excessiva del to.
- Canviar playbackRate també modifica el to. L’ordre harmònic usa la tonalitat original i no fa correcció tonal.
- El comportament amb el mòbil bloquejat, Bluetooth i navegadors iOS requereix proves en dispositius físics.
