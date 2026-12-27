import {dirname,resolve,isAbsolute} from 'node:path'
import {parseBibliographyText,type ImportedPaper} from './bibliography-text.js'
export {cleanDoi,type ImportedPaper} from './bibliography-text.js'

/** Only the user-authorized desktop import can resolve attachment paths. */
export function parseBibliography(text:string,filename:string):ImportedPaper[]{
  return parseBibliographyText(text,path=>isAbsolute(path)?path:resolve(dirname(filename),path))
}
