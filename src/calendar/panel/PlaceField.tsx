// Das Feld «Ort» mit Vorschlägen (K10.4): beim Tippen Orte aus bisherigen Terminen und dem
// Adressbuch; ist es eingeschaltet, nach einer kurzen Pause auch Adressen und Orte aus dem Netz.
import { useEffect, useRef, useState } from 'preact/hooks'
import {
  mergePlaces,
  ONLINE_MIN_LENGTH,
  type Place,
  type PlaceSource,
  suggestPlaces,
} from '../../core/places/places'
import { t, useApp } from '../app-context'
import { Marked, SearchProvider } from '../settings/Marked'

interface Props {
  value: string
  disabled: boolean
  onChange(text: string): void
}

/** So lange ruht die Eingabe, bevor eine Anfrage ins Netz geht */
const ONLINE_DELAY_MS = 350
const LOCAL_LIMIT = 6
const LIMIT = 10

const SOURCE_LABEL: Record<PlaceSource, string> = {
  used: 'placesUsed',
  contact: 'placesContact',
  swisstopo: 'placesSwisstopo',
  osm: 'placesOsm',
}

const isOnline = ({ source }: Place) => source === 'swisstopo' || source === 'osm'

export function PlaceField({ value, disabled, onChange }: Props) {
  const { places, settings } = useApp()
  const [local, setLocal] = useState<Place[] | null>(null)
  const [found, setFound] = useState<{ query: string; places: Place[] }>({ query: '', places: [] })
  /** Erst Tippen öffnet die Liste; ein bestehender Ort allein schlägt nichts vor */
  const [isOpen, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const isLoading = useRef(false)

  const loadLocal = () => {
    if (!places || isLoading.current) return
    isLoading.current = true
    places.local().then(setLocal, () => setLocal([]))
  }

  const wantsOnline =
    isOpen && places !== null && settings.placesOnline && value.trim().length >= ONLINE_MIN_LENGTH
  useEffect(() => {
    if (!wantsOnline || !places) return
    const abort = new AbortController()
    const timer = setTimeout(() => {
      places.online(value, abort.signal).then(
        (list) => !abort.signal.aborted && setFound({ query: value, places: list }),
        () => {},
      )
    }, ONLINE_DELAY_MS)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [wantsOnline, places, value])

  const shown = isOpen
    ? mergePlaces(
        [
          suggestPlaces(local ?? [], value, LOCAL_LIMIT),
          // Antworten zu einer früheren Eingabe gelten nicht mehr
          wantsOnline && found.query === value ? found.places : [],
        ],
        LIMIT,
      )
    : []
  const isListed = shown.length > 0
  // Das Feld des Eintrags rollt: Die Liste soll ganz zu sehen sein, auch wenn sie wächst
  const listed = useRef<HTMLDivElement>(null)
  const count = shown.length
  useEffect(() => {
    if (count > 0) listed.current?.scrollIntoView({ block: 'nearest' })
  }, [count])

  const pick = (place: Place) => {
    onChange(place.text)
    setOpen(false)
    setActive(-1)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (!isListed) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const last = shown.length - 1
      setActive((current) =>
        event.key === 'ArrowDown'
          ? current >= last
            ? 0
            : current + 1
          : current <= 0
            ? last
            : current - 1,
      )
    } else if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      const place = shown[active]
      if (!place) return
      event.preventDefault()
      event.stopPropagation()
      pick(place)
    } else if (event.key === 'Escape') {
      // Nur die Liste schliesst, nicht das Feld des Eintrags
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      setActive(-1)
    }
  }

  return (
    <div class="placef">
      <input
        id="lk-location"
        type="text"
        data-f="location"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isListed}
        aria-controls="lk-places"
        aria-activedescendant={isListed && active >= 0 ? `lk-place-${active}` : undefined}
        autocomplete="off"
        value={value}
        disabled={disabled}
        onFocus={loadLocal}
        onInput={(event) => {
          loadLocal()
          setOpen(true)
          setActive(-1)
          onChange(event.currentTarget.value)
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setOpen(false)
          setActive(-1)
        }}
      />
      {isListed && (
        <div class="places" ref={listed}>
          <div class="pl" id="lk-places" role="listbox" aria-label={t('placesList')}>
            <SearchProvider value={value}>
              {shown.map((place, index) => (
                // biome-ignore lint/a11y/useKeyWithClickEvents: Die Tasten nimmt das Feld «Ort»
                <div
                  key={`${place.source}:${place.text}`}
                  class="opt"
                  id={`lk-place-${index}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={index === active}
                  // Das Feld behält den Fokus, sonst schlösse die Liste vor dem Klick
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(place)}
                >
                  <span class="pt">
                    <Marked text={place.text} />
                  </span>
                  <span class="ps">
                    {place.detail && (
                      <>
                        <Marked text={place.detail} />
                        {' · '}
                      </>
                    )}
                    {t(SOURCE_LABEL[place.source])}
                  </span>
                </div>
              ))}
            </SearchProvider>
          </div>
          {shown.some(isOnline) && <p class="credit">{t('placesCredit')}</p>}
        </div>
      )}
    </div>
  )
}
