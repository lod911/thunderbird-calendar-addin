// Was Linus-Kalender unter «Über» von sich sagt: im eigenen Dialog «Einstellungen» und, über das
// Über-Gespräch, in denen der anderen Linus-Add-ins. Die eine Stelle, die Change-Log, Pakete,
// Vermerk und Lizenz zusammenträgt.
import libraries from 'virtual:libraries'
import license from '../../LICENSE?raw'
import notice from '../../NOTICE?raw'
import installed from '../changelog.json'
import { buildAbout, type LinusAbout, publishedWithin } from '../linus-common/about'

export const REPOSITORY = 'https://github.com/lod911/thunderbird-calendar-addin'

export interface AboutSource {
  /** So heisst das Add-in in Thunderbird */
  name: string
  /** Die installierte Version laut Manifest */
  version: string
  licenseNote: string
  /** Der Satz zum Linus-Editor, der ohne npm-Seite im Add-in steckt */
  libraryNote: string
  /** Die veröffentlichten Versionen, aus dem Netz */
  loadPublished(): Promise<unknown>
}

export async function describeAbout(source: AboutSource): Promise<LinusAbout> {
  return buildAbout({
    name: source.name,
    version: source.version,
    repository: REPOSITORY,
    licenseNote: source.licenseNote,
    notice,
    license,
    installed,
    published: await publishedWithin(source.loadPublished),
    libraries,
    libraryNote: source.libraryNote,
  })
}
