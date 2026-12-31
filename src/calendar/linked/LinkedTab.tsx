// Die zweite Lasche im seitlichen Feld: die verknüpften Termine, einzeln oder alle auf einmal.
import type { Item } from '../../core/calendar/types'
import { formatDayWithWeekday, formatTime } from '../../core/format/format'
import { sameItem } from '../../core/linked/linked'
import { t, useAreas } from '../app-context'
import { Icon } from '../icons'
import { usePanel } from '../panel/panel-context'
import { useLinkedActions } from './linked-actions'

export type PanelTab = 'data' | 'linked'

const TABS: PanelTab[] = ['data', 'linked']

interface TabsProps {
  tab: PanelTab
  count: number
  onTab(tab: PanelTab): void
}

export function PanelTabs({ tab, count, onTab }: TabsProps) {
  return (
    <div class="ltabs" role="tablist" aria-label={t('linkedTabsLabel')}>
      {TABS.map((id) => (
        <button
          key={id}
          type="button"
          role="tab"
          data-tab={id}
          aria-selected={tab === id}
          onClick={() => onTab(id)}
        >
          {id === 'data' ? t('linkedTabData') : t('linkedTab', count)}
        </button>
      ))}
    </div>
  )
}

/** «09:00–10:00» oder «ganztägig» */
const timeOf = ({ isAllDay, startMs, endMs }: Item): string =>
  isAllDay ? t('allDay') : `${formatTime(startMs ?? 0)}–${formatTime(endMs ?? startMs ?? 0)}`

interface Props {
  item: Item
  group: Item[]
  /** Bei den Angaben steht Ungespeichertes: Es ginge mit dem Lösen oder Löschen verloren */
  isUnsaved: boolean
}

export function LinkedTab({ item, group, isUnsaved }: Props) {
  const areas = useAreas()
  const panel = usePanel()
  const linked = useLinkedActions()
  const isProvisional = group.some((other) => other.isProvisional)

  const goTo = (target: Item) => {
    areas?.show(target)
    panel.openItem(target, 'linked')
  }
  const remove = async (items: Item[]) => {
    const isOwnGone = items.some((other) => sameItem(other, item))
    if (!isOwnGone || !panel.state) {
      await linked.remove(items)
      return
    }
    const isClosed = await panel.write(panel.state.operation, () => linked.remove(items))
    const next = group.find((other) => !items.includes(other))
    if (isClosed && next) goTo(next)
  }

  return (
    <>
      <div class="pc" data-panel="linked">
        {isUnsaved && (
          <div class="dayp warn" data-note="linked-unsaved" role="status">
            {t('linkedUnsaved')}
          </div>
        )}
        <p class="lkhead">
          <span class={`chip${isProvisional ? ' prov' : ''}`}>
            {t(isProvisional ? 'linkedProvisional' : 'linkedDefinite')}
          </span>
          <span class="muted small">{t('linkedHint')}</span>
        </p>
        <ol class="lklist">
          {group.map((other) => {
            const isOwn = sameItem(other, item)
            return (
              <li key={`${other.calendarId}\n${other.id}`} class={isOwn ? 'own' : undefined}>
                <button
                  type="button"
                  class="go"
                  aria-current={isOwn}
                  title={t('mailShowInCalendar')}
                  disabled={!areas}
                  onClick={() => goTo(other)}
                >
                  <b>{formatDayWithWeekday(other.startMs ?? 0)}</b>
                  <span class="muted">
                    {[
                      timeOf(other),
                      isOwn && t('linkedOpen'),
                      other.isProvisional !== isProvisional && t('linkedDefinite'),
                      other.title !== item.title && other.title,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </button>
                <button
                  type="button"
                  class="ib"
                  data-act="unlink"
                  aria-label={t('linkedUnlink')}
                  title={t('linkedUnlink')}
                  disabled={isUnsaved || other.isReadOnly}
                  onClick={() => void linked.unlink([other])}
                >
                  <Icon name="unlink" />
                </button>
                <button
                  type="button"
                  class="ib"
                  data-act="delete-one"
                  aria-label={t('linkedDelete')}
                  title={t('linkedDelete')}
                  disabled={isUnsaved || other.isReadOnly}
                  onClick={() => void remove([other])}
                >
                  <Icon name="trash" />
                </button>
              </li>
            )
          })}
        </ol>
        {isProvisional && (
          <div class="lkkeep">
            <button
              type="button"
              class="btn"
              data-act="keep"
              disabled={isUnsaved}
              onClick={() => void linked.keepOnly(item, group)}
            >
              <Icon name="check" />
              {t('linkedKeep')}
            </button>
            <span class="muted small">{t('linkedKeepHint', group.length - 1)}</span>
          </div>
        )}
      </div>
      <div class="pf">
        {isProvisional && (
          <button
            type="button"
            class="btn pri"
            data-act="confirm-all"
            disabled={isUnsaved}
            onClick={() => void linked.confirm(group)}
          >
            {t('linkedConfirmAll', group.filter((other) => other.isProvisional).length)}
          </button>
        )}
        <div class="pfr">
          <button
            type="button"
            class="btn"
            data-act="unlink-all"
            disabled={isUnsaved}
            onClick={() => void linked.unlink(group)}
          >
            {t('linkedUnlinkAll')}
          </button>
          <button
            type="button"
            class="btn dng"
            data-act="delete-all"
            disabled={isUnsaved}
            onClick={() => void remove(group)}
          >
            {t('linkedDeleteAll')}
          </button>
        </div>
      </div>
    </>
  )
}
