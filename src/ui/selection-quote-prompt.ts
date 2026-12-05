import {formatSelectionQuotes,type SelectionQuote} from '../protocol/selection-quotes.js'
import {parseBotCommand} from './state/bots.js'

/** Keep the routing command outside context; only its task receives quotations. */
export function formatConversationSelectionQuotes(quotes:readonly SelectionQuote[],text:string):string{
  if(!quotes.length)return text
  const command=parseBotCommand(text)
  return command ? `/bot:${command.botId} ${formatSelectionQuotes(quotes,command.instruction)}` : formatSelectionQuotes(quotes,text)
}
