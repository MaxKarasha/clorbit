// Ukrainian strings: the "waiting for you" queue and the summary after an absence.
import type en from '../en/inbox';

export default {
  'ibx.title': 'Чекають на тебе',
  'ibx.waits': 'чекає {d}',
  'ibx.none': 'Ніхто на тебе не чекає.',
  'ibx.ready': 'Відповідь готова, твій хід',
  'ibx.moreReady': 'і ще {n}|і ще {n}|і ще {n}',
  'ibx.since': 'З твого останнього візиту ({ago})',
  'ibx.sinceSessions': 'працювала {n} сесія|працювали {n} сесії|працювали {n} сесій',
  'ibx.sinceTokens': '{n} токенів',
  'ibx.sinceAuto': '{count} автоматичний запуск|{count} автоматичні запуски|{count} автоматичних запусків',
  'ibx.subagents': '{n} субагент|{n} субагенти|{n} субагентів',
} satisfies Record<keyof typeof en, string>;
