// Einstieg des Skripts, das Thunderbird in jede gezeigte Mail lädt (K5.1). Es fragt das
// Hintergrundskript, ob die Mail eine Einladung hat, und zeigt dann die Karte.
import type { CardReply } from '../core/invitation/messages'
import { showCard } from './card'

const started = performance.now()

showCard(document, (request) => browser.runtime.sendMessage(request) as Promise<CardReply>)
  .then((shown) => {
    // So lange dauerte es vom Laden der Mail bis zur Karte; die Prüfung im Thunderbird liest es
    if (shown) shown.host.dataset.ms = String(Math.round(performance.now() - started))
  })
  .catch((error: unknown) => {
    console.error('[Linus-Kalender] Einladungskarte nicht gezeigt', error)
  })
