// Ukrainian strings: the ⌘K palette and the resume command.
import type en from '../en/palette';

export default {
  'cmdk.open': 'Пошук по всьому',
  'cmdk.placeholder': 'Шукай сесії, розмови, скіли, сторінки…',
  'cmdk.results': 'Результати',
  'cmdk.pages': 'Сторінки',
  'cmdk.recent': 'Останні сесії',
  'cmdk.sessions': 'Сесії',
  'cmdk.skills': 'Скіли',
  'cmdk.text': 'Сказано в розмовах',
  'cmdk.searching': 'Шукаю в розмовах…',
  'cmdk.indexing': 'Перше читання розмов: {done} з {total} файлів. Результатів може побільшати.',
  'cmdk.none': 'Нічого не знайдено. Спробуй менше слів або коротші.',
  'cmdk.failed': 'Пошук не відповів. Введи запит ще раз.',
  'cmdk.matches': '{n} збіг|{n} збіги|{n} збігів',
  'cmdk.resume': 'Копіювати команду resume',
  'cmdk.copied': 'Скопійовано',
  'cmdk.k.move': 'вибір',
  'cmdk.k.open': 'відкрити',
  'cmdk.k.resume': 'копіювати команду resume',
  'cmdk.k.close': 'закрити',
  'session.resume': 'Копіювати команду resume',
} satisfies Record<keyof typeof en, string>;
