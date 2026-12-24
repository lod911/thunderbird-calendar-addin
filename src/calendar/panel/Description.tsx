// Die Beschreibung im seitlichen Feld. Der Editor-Baustein ist gross und wird erst geholt, wenn
// das Feld zum ersten Mal aufgeht: So bleibt der Start des Tabs schnell.
import { useEffect, useState } from 'preact/hooks'
import type { DescriptionProps } from './DescriptionEditor'

type Loaded = typeof import('./DescriptionEditor')
let loaded: Loaded | null = null

export function Description(props: DescriptionProps) {
  const [module, setModule] = useState(loaded)
  useEffect(() => {
    if (module) return
    let isCurrent = true
    void import('./DescriptionEditor').then((ready) => {
      loaded = ready
      if (isCurrent) setModule(ready)
    })
    return () => {
      isCurrent = false
    }
  }, [module])

  if (module) return <module.default {...props} />
  return (
    <div class="desc">
      <div
        id={props.id}
        class="note rich empty"
        data-f="description"
        data-placeholder={props.placeholder}
        aria-busy="true"
      />
    </div>
  )
}
