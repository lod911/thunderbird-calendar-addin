// Die Texte aus `_locales/de` für Tests der Logik, die Sätze der Oberfläche zusammensetzt.
import type { Translate } from '../../src/core/format/format'
import { fakeGetMessage } from './fake-messenger'

export const t: Translate = (key, ...values) => fakeGetMessage(key, values.map(String))
