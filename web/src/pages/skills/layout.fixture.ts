// The prototype v7 dataset (50 skills in 8 groups, explicit references and co-usage) for the layout tests.
export const V7_NODES: [string, string, number][] = [
  ['brainstorming','superpowers',10],['writing-plans','superpowers',18],['executing-plans','superpowers',2],['subagent-driven-development','superpowers',5],
  ['test-driven-development','superpowers',1],['systematic-debugging','superpowers',6],['verification-before-completion','superpowers',0],['using-git-worktrees','superpowers',0],
  ['finishing-a-development-branch','superpowers',0],['requesting-code-review','superpowers',0],['writing-skills','superpowers',4],
  ['hyperframes','hyperframes',3],['hyperframes-cli','hyperframes',1],['hyperframes-registry','hyperframes',1],['media-use','hyperframes',1],['slideshow','hyperframes',0],['figma','hyperframes',0],['remotion-to-hyperframes','hyperframes',0],
  ['roadmap-update','pm',0],['prioritization-frameworks','pm',0],['backlog-triage','pm',0],
  ['ukr-voice','ukr',1],['ukr-humanize','ukr',1],['ukr-proofread','ukr',1],
  ['design-variants','own',7],['design-taste-frontend','own',22],['frontend-design','own',14],['emil-design-eng','own',11],['redesign-existing-projects','own',5],['stitch-design-taste','own',0],
  ['promo-video','own',5],['flux-image','own',2],['remotion-best-practices','own',0],['karasha-brand','own',2],['en-voice','own',1],
  ['dishgraph-hub','dish',2],['dishgraph-feature','dish',5],['dishgraph-release','dish',3],
  ['gitlab-ci-deploy','banza',7],['qes-signing','banza',2],['banza-portal-pages','banza',0],
  ['lomolu-hub','lomolu',3],['lomolu-delegate','lomolu',3],['lomolu-content-batch','lomolu',2],['lomolu-listening-clips','lomolu',2],['lomolu-prod-data','lomolu',2],['lomolu-ship','lomolu',2],['lomolu-lo-style','lomolu',1],['lomolu-voice-en','lomolu',1],
];
export const V7_REFS: [string, string][] = [
  ['design-variants','stitch-design-taste'],['design-variants','design-taste-frontend'],['design-variants','frontend-design'],['design-variants','emil-design-eng'],['design-variants','redesign-existing-projects'],['design-variants','brainstorming'],
  ['promo-video','remotion-best-practices'],['promo-video','frontend-design'],['promo-video','flux-image'],['promo-video','hyperframes'],['promo-video','hyperframes-cli'],['promo-video','hyperframes-registry'],['promo-video','media-use'],['promo-video','ukr-voice'],
  ['karasha-brand','ukr-humanize'],['karasha-brand','ukr-proofread'],['en-voice','ukr-voice'],['ukr-humanize','ukr-proofread'],
  ['hyperframes','remotion-to-hyperframes'],['hyperframes','hyperframes-cli'],['hyperframes','hyperframes-registry'],['hyperframes','figma'],['hyperframes','media-use'],['hyperframes','slideshow'],
  ['remotion-to-hyperframes','hyperframes'],['slideshow','hyperframes'],
  ['hyperframes-cli','hyperframes-registry'],['hyperframes-cli','media-use'],['hyperframes-cli','slideshow'],['figma','media-use'],
  ['systematic-debugging','test-driven-development'],['systematic-debugging','verification-before-completion'],
  ['executing-plans','using-git-worktrees'],['executing-plans','test-driven-development'],['executing-plans','finishing-a-development-branch'],['executing-plans','writing-plans'],['executing-plans','requesting-code-review'],['executing-plans','subagent-driven-development'],['executing-plans','verification-before-completion'],['executing-plans','systematic-debugging'],
  ['brainstorming','writing-plans'],['writing-plans','executing-plans'],['writing-plans','subagent-driven-development'],['writing-plans','using-git-worktrees'],
  ['writing-skills','test-driven-development'],['subagent-driven-development','using-git-worktrees'],['subagent-driven-development','finishing-a-development-branch'],
  ['roadmap-update','prioritization-frameworks'],['roadmap-update','backlog-triage'],['roadmap-update','ukr-humanize'],['backlog-triage','ukr-humanize'],['backlog-triage','roadmap-update'],['backlog-triage','prioritization-frameworks'],['prioritization-frameworks','backlog-triage'],['prioritization-frameworks','roadmap-update'],
  ['dishgraph-feature','dishgraph-hub'],['dishgraph-feature','dishgraph-release'],['dishgraph-feature','brainstorming'],['dishgraph-feature','writing-plans'],['dishgraph-feature','subagent-driven-development'],
  ['dishgraph-hub','dishgraph-feature'],['dishgraph-release','dishgraph-hub'],
];
export const V7_CO: [string, string, number][] = [['design-taste-frontend','frontend-design',9],['emil-design-eng','frontend-design',6],['emil-design-eng','design-taste-frontend',5],['brainstorming','frontend-design',3],['writing-plans','systematic-debugging',4],['promo-video','flux-image',2],['redesign-existing-projects','design-taste-frontend',3],['writing-skills','brainstorming',2],['lomolu-hub','lomolu-delegate',3],['lomolu-ship','lomolu-prod-data',2],['gitlab-ci-deploy','qes-signing',2]];
export const V7_TITLES: Record<string, string> = {'superpowers': 'SUPERPOWERS   plugin', 'hyperframes': 'HYPERFRAMES   plugin', 'pm': 'PM-KIT-UA   plugin', 'ukr': 'UKR-DEV-KIT   plugin', 'own': 'OWN SKILLS   ~/.claude/skills', 'dish': 'DISHGRAPH   project', 'banza': 'BASEPORTAL   project', 'lomolu': 'LOMOLU   project'};
