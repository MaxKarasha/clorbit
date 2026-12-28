// Ukrainian dictionary. Each part is checked against its English counterpart, so keys stay in sync.
import type en from '../en';
import changes from './changes';
import core from './core';
import galaxy from './galaxy';
import inbox from './inbox';
import mock from './mock';
import pages from './pages';
import palette from './palette';
import settings from './settings';
import skills from './skills';

const uk: Record<keyof typeof en, string> = { ...core, ...galaxy, ...pages, ...mock, ...settings, ...changes, ...skills, ...palette, ...inbox };
export default uk;
