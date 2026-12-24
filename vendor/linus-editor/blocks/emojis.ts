/** Emoji-Auswahl, fest eingebaut (offline). Suchwörter Deutsch und Englisch. */

export interface Emoji {
  char: string
  words: string
}

const LISTS: Record<string, string> = {
  Smileys: `😀 grinsen lachen freude smile happy|😃 lachen freude|😄 lachen freude augen|😁 strahlen grinsen|😆 lachen lustig|😅 schweiss erleichtert puh|🤣 lachen boden rofl|😂 tränen lachen lol|🙂 lächeln freundlich|🙃 kopfüber ironie|😉 zwinkern wink|😊 lächeln erröten danke|😇 engel heilig|🥰 verliebt herzen|😍 verliebt augen|🤩 begeistert sterne wow|😘 kuss|😋 lecker|😜 zunge frech|🤪 verrückt|🤗 umarmung|🤭 kichern hoppla|🤫 psst ruhe geheim|🤔 denken überlegen think|🫡 salutieren verstanden jawohl|🤐 schweigen mund|🤨 skeptisch augenbraue|😐 neutral|😑 ausdruckslos|😶 sprachlos|😏 schmunzeln|😒 genervt|🙄 augen rollen|😬 grimasse peinlich|😌 erleichtert zufrieden|😔 nachdenklich traurig|😴 schlafen müde|😷 maske krank|🤒 fieber krank|🤕 verletzt|🥵 heiss hitze|🥶 kalt frieren|😵 schwindlig|🤯 explodieren kopf unglaublich|🥳 party feiern geburtstag|😎 cool sonnenbrille|🤓 nerd streber|🧐 monokel prüfen|😕 verwirrt|😟 besorgt|🙁 traurig|😮 erstaunt|😲 überrascht|😳 verlegen|🥺 bitte flehen|😨 angst|😰 angstschweiss|😢 weinen traurig|😭 heulen|😱 schrei schock|😖 gequält|😩 erschöpft|😫 müde|🥱 gähnen langweilig|😤 schnauben|😡 wütend|😠 ärger|🤬 fluchen|💀 totenkopf|🤖 roboter bot|👻 geist`,
  'Hände & Personen': `👍 daumen hoch gut ok ja|👎 daumen runter schlecht nein|👌 ok perfekt|✌️ sieg peace|🤞 daumen drücken glück|🤝 handschlag einig deal|👏 applaus bravo|🙌 hurra jubel|🙏 danke bitte beten|👋 winken hallo tschüss|✋ stopp hand|🤚 hand|💪 stark muskel kraft|👈 links zeigen|👉 rechts zeigen|👆 oben zeigen|👇 unten zeigen|☝️ wichtig finger|✍️ schreiben unterschrift|🫶 herz hände|🤷 schulterzucken keine ahnung|🤦 stirn peinlich|🙋 melden frage|🙅 nein verboten|🙆 ok ja|👀 augen schauen|🧠 gehirn denken|👤 person benutzer|👥 gruppe team|👨‍💻 entwickler computer|👩‍💻 entwicklerin computer|👷 bau arbeiter|👮 polizei|🧑‍🏫 lehrperson schulung|👶 baby|👨‍👩‍👧 familie|🏃 rennen eile|🚶 gehen|🧘 ruhe yoga`,
  Symbole: `✅ erledigt haken ok done check|☑️ haken kästchen|✔️ haken häkchen|❌ falsch kreuz nein fehler|✖️ kreuz mal|❗ ausrufezeichen wichtig|❓ fragezeichen frage|‼️ wichtig doppelt|⚠️ achtung warnung warning|⛔ verboten stopp|🚫 verboten|🛑 stopp stop|ℹ️ info information|💡 idee tipp licht|🔔 glocke erinnerung|🔕 stumm|📢 ankündigung|📣 megafon|💬 sprechblase kommentar|💭 gedanke|➡️ pfeil rechts|⬅️ pfeil links|⬆️ pfeil hoch|⬇️ pfeil runter|↗️ pfeil steigend|↘️ pfeil fallend|🔄 aktualisieren wiederholen|🔁 wiederholen|➕ plus hinzufügen|➖ minus|✳️ stern|⭐ stern favorit|🌟 stern leuchtend|✨ funkeln neu|🔥 feuer heiss dringend|💥 knall|💯 hundert perfekt|🆕 neu new|🆗 ok|🆘 hilfe sos|🔴 rot kreis|🟠 orange kreis|🟡 gelb kreis|🟢 grün kreis|🔵 blau kreis|🟣 violett kreis|⚫ schwarz kreis|⚪ weiss kreis|🟥 rot quadrat|🟨 gelb quadrat|🟩 grün quadrat|🟦 blau quadrat|1️⃣ eins 1|2️⃣ zwei 2|3️⃣ drei 3|4️⃣ vier 4|5️⃣ fünf 5|6️⃣ sechs 6|7️⃣ sieben 7|8️⃣ acht 8|9️⃣ neun 9|🔟 zehn 10|♻️ recycling|∞ unendlich|©️ copyright|®️ marke`,
  'Büro & Technik': `📧 mail email|✉️ brief umschlag|📨 mail eingang|📩 mail senden|📎 büroklammer anhang|📌 pin wichtig|📍 ort standort|📅 kalender datum termin|📆 kalender|🗓️ kalender termin|⏰ wecker zeit|⏱️ stoppuhr|⏳ sanduhr warten|🕐 uhr zeit|📞 telefon anruf|📱 handy smartphone|💻 laptop computer|🖥️ bildschirm pc|⌨️ tastatur|🖱️ maus|🖨️ drucker|💾 speichern diskette|💿 cd|🔋 akku batterie|🔌 stecker strom|📁 ordner|📂 ordner offen|🗂️ register ablage|📄 dokument seite|📃 dokument|📑 lesezeichen|📊 diagramm balken statistik|📈 steigend wachstum|📉 fallend rückgang|📋 klemmbrett liste aufgabe|📝 notiz schreiben|✏️ stift bleistift|🖊️ kugelschreiber|🖍️ farbstift|📏 lineal|✂️ schere schneiden|🔍 suchen lupe|🔎 suchen lupe|🔒 schloss sicher|🔓 offen schloss|🔑 schlüssel passwort|🛡️ schild schutz|🔧 werkzeug schraubenschlüssel|🔨 hammer|🛠️ werkzeug reparatur|⚙️ zahnrad einstellungen|🧰 werkzeugkasten|🔗 link kette|🧪 test labor|🐛 bug fehler käfer|🚀 rakete start launch|🎯 ziel treffer|🏁 ziel fertig|🏆 pokal gewinn|🥇 gold erster|🎓 abschluss schule|💼 koffer arbeit|🏢 büro gebäude|🏭 fabrik|🏠 haus zuhause|🏦 bank|💰 geld|💵 dollar geld|💶 euro geld|💳 karte zahlung|🧾 rechnung beleg|🛒 einkauf warenkorb|📦 paket lieferung|🚚 lieferung lastwagen|⚖️ waage recht|🗑️ löschen abfall|🧹 aufräumen besen|🎤 mikrofon|🎧 kopfhörer|📷 kamera foto|🎥 video film`,
  'Natur & Essen': `☀️ sonne wetter|🌤️ sonne wolke|☁️ wolke cloud|🌧️ regen|⛈️ gewitter|❄️ schnee kalt|⛄ schneemann|🌈 regenbogen|⚡ blitz strom schnell|🌙 mond nacht|🌍 erde welt global|🌱 pflanze wachsen|🌳 baum|🌲 tanne|🌸 blüte frühling|🌻 sonnenblume|🍀 glück klee|🍁 herbst blatt|🐶 hund|🐱 katze|🐭 maus|🐻 bär|🦊 fuchs|🐝 biene|🦋 schmetterling|🐢 schildkröte langsam|🐟 fisch|🦄 einhorn|☕ kaffee pause|🍵 tee|🍺 bier|🍻 prost anstossen|🥂 anstossen feiern|🍷 wein|🍕 pizza|🍔 burger|🥗 salat|🍝 pasta|🍎 apfel|🍌 banane|🍓 erdbeere|🍰 kuchen|🎂 geburtstag torte|🍫 schokolade|🧀 käse|🥐 gipfeli croissant|🍞 brot`,
  'Anlässe & Reisen': `🎉 party feier konfetti glückwunsch|🎊 konfetti|🎈 ballon|🎁 geschenk|🎄 weihnachten baum|🎅 samichlaus weihnachten|🎆 feuerwerk neujahr|🐣 ostern küken|🎃 halloween kürbis|❤️ herz liebe rot|🧡 herz orange|💛 herz gelb|💚 herz grün|💙 herz blau|💜 herz violett|🖤 herz schwarz|💔 gebrochen herz|💐 blumen strauss|🌹 rose|⚽ fussball sport|🏀 basketball|🎾 tennis|⛷️ ski|🚴 velo rad|🏊 schwimmen|🥾 wandern|🏔️ berg schnee|🏖️ strand ferien|🏕️ camping|✈️ flugzeug reise ferien|🚆 zug bahn|🚗 auto|🚌 bus|🚲 velo fahrrad|⛴️ schiff|🗺️ karte|🧳 koffer ferien|🏨 hotel|🎵 musik note|🎬 film|🎮 spiel|🎲 würfel spiel|🧩 puzzle|📚 bücher lesen|🇨🇭 schweiz flagge|🇩🇪 deutschland flagge|🇦🇹 österreich flagge|🇫🇷 frankreich flagge|🇮🇹 italien flagge|🇪🇺 europa eu flagge|🇬🇧 england flagge|🇺🇸 usa flagge`,
}

export const EMOJI_GROUPS: readonly { name: string; emojis: readonly Emoji[] }[] = Object.entries(
  LISTS,
).map(([name, list]) => ({
  name,
  emojis: list.split('|').map((entry) => {
    const space = entry.indexOf(' ')
    return { char: entry.slice(0, space), words: entry.slice(space + 1) }
  }),
}))

/** Findet Emojis, bei denen jedes Suchwort am Anfang eines Begriffs steht. */
export function searchEmojis(query: string): Emoji[] {
  const parts = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return []
  return EMOJI_GROUPS.flatMap(({ emojis }) => emojis).filter(({ words }) => {
    const terms = words.split(' ')
    return parts.every((part) => terms.some((term) => term.startsWith(part)))
  })
}
