import { useState } from 'react'
import { DOCS, PLACES, SIGNALS, THIS, type Doc, type Signal } from './model'

/** The prototype's one store: signals and documents, and what a person does to them. Nothing reaches a relay. */
export function useConcept(startDoc?: string) {
  const [signals, setSignals] = useState<Signal[]>(SIGNALS)
  const [docs, setDocs] = useState<Doc[]>(DOCS)
  const [openDoc, setOpenDoc] = useState<string | null>(startDoc ?? null)
  const editSignal = (id: string, f: (s: Signal) => Signal) => setSignals((all) => all.map((s) => (s.id === id ? f(s) : s)))
  return {
    places: PLACES,
    signals,
    docs,
    openDoc,
    setOpenDoc,
    /** Search's Add: the place now lists the signal too. */
    addTo: (id: string, place: string) => editSignal(id, (s) => ({ ...s, places: s.places.includes(place) ? s.places : [...s.places, place], removed: s.removed?.filter((x) => x !== place) })),
    remove: (id: string) => editSignal(id, (s) => ({ ...s, removed: [...(s.removed ?? []), THIS] })),
    putBack: (id: string) => editSignal(id, (s) => ({ ...s, removed: s.removed?.filter((x) => x !== THIS) })),
    editDoc: (id: string, f: (d: Doc) => Doc) => setDocs((all) => all.map((d) => (d.id === id ? f(d) : d))),
    newDoc: () => {
      const id = `d${Date.now()}`
      setDocs((all) => [{ id, title: '', by: 'Miky', edited: 'just now', blocks: [] }, ...all])
      setOpenDoc(id)
    },
  }
}

export type Concept = ReturnType<typeof useConcept>
