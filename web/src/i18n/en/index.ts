// English dictionary (default language), merged from per-area files.
import changes from './changes';
import core from './core';
import galaxy from './galaxy';
import inbox from './inbox';
import mock from './mock';
import pages from './pages';
import palette from './palette';
import settings from './settings';
import skills from './skills';

const en = { ...core, ...galaxy, ...pages, ...mock, ...settings, ...changes, ...skills, ...palette, ...inbox };
export default en;
