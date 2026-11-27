'use strict';
// Checks northlight.cloud.json for bad names and missing or wrong tags. Read-only: it only inspects data.

const ENVS = ['dev', 'test', 'prod'];
const REQUIRED_TAGS = ['owner', 'env', 'cost-center'];
const TYPES = ['resourceGroup', 'webApp', 'storageAccount'];

const NAME_RULES = {
  resourceGroup: {
    label: 'Resource group',
    pattern: /^rg-([a-z0-9]{2,20})-(dev|test|prod)-([a-z]{2,5})$/,
    help: 'must look like rg-<workload>-<env>-<region>, for example rg-northlight-prod-weu (lowercase letters and digits; env is dev, test or prod)'
  },
  webApp: {
    label: 'Web app',
    pattern: /^app-([a-z0-9]{2,20})-(dev|test|prod)-([a-z]{2,5})$/,
    help: 'must look like app-<workload>-<env>-<region>, for example app-northlight-prod-weu (lowercase letters and digits; env is dev, test or prod)'
  },
  storageAccount: {
    label: 'Storage account',
    pattern: /^st([a-z0-9]+?)(dev|test|prod)([a-z]{2,5})$/,
    help: 'must look like st<workload><env><region>, for example stnorthlightprodweu (3 to 24 lowercase letters and digits, no hyphens; env is dev, test or prod)'
  }
};

function isObject(x) {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

// The environment written in a name (dev, test or prod), or null if the name is not valid.
function envInName(type, name) {
  const rule = NAME_RULES[type];
  if (!rule || typeof name !== 'string') return null;
  if (type === 'storageAccount' && (name.length < 3 || name.length > 24)) return null;
  const m = rule.pattern.exec(name);
  return m ? m[2] : null;
}

// Returns a list of problems: { index, message }. index is the position in "resources", or -1 for the file as a whole.
function checkCloud(doc) {
  const problems = [];
  const add = (index, message) => problems.push({ index, message });

  if (!isObject(doc)) { add(-1, 'The file must contain a JSON object.'); return problems; }
  if (doc.schemaVersion !== 1) add(-1, 'schemaVersion must be 1.');
  if (!Array.isArray(doc.resources) || doc.resources.length === 0) { add(-1, '"resources" must be a non-empty list.'); return problems; }

  const resources = doc.resources;
  const seenNames = new Map();
  const groups = new Map();   // resource group name -> env in its name

  // First pass: resource groups, so other resources can point at them.
  resources.forEach((r) => {
    if (isObject(r) && r.type === 'resourceGroup' && typeof r.name === 'string') groups.set(r.name, envInName('resourceGroup', r.name));
  });

  resources.forEach((r, i) => {
    if (!isObject(r)) { add(i, 'Resource ' + (i + 1) + ' must be an object.'); return; }
    const type = r.type;
    if (TYPES.indexOf(type) === -1) { add(i, 'Unknown type "' + type + '". Use ' + TYPES.join(', ') + '.'); return; }
    const rule = NAME_RULES[type];
    const name = r.name;

    // ---- name
    let nameEnv = null;
    if (typeof name !== 'string' || !name) {
      add(i, rule.label + ' needs a name.');
    } else {
      if (type === 'storageAccount' && !/^[a-z0-9]+$/.test(name)) {
        add(i, rule.label + ' name "' + name + '" may contain only lowercase letters and digits (no hyphens, underscores or capitals).');
      } else if (type === 'storageAccount' && (name.length < 3 || name.length > 24)) {
        add(i, rule.label + ' name "' + name + '" must be 3 to 24 characters long (it is ' + name.length + ').');
      } else if (!rule.pattern.test(name)) {
        add(i, rule.label + ' name "' + name + '" ' + rule.help + '.');
      } else {
        nameEnv = rule.pattern.exec(name)[2];
      }
      const key = name.toLowerCase();
      if (seenNames.has(key)) add(i, 'Name "' + name + '" is used more than once (also resource ' + (seenNames.get(key) + 1) + ').');
      else seenNames.set(key, i);
    }

    // ---- tags
    const tags = r.tags;
    if (!isObject(tags)) {
      add(i, rule.label + ' "' + name + '" has no tags. Required: ' + REQUIRED_TAGS.join(', ') + '.');
    } else {
      REQUIRED_TAGS.forEach((tag) => {
        if (Object.prototype.hasOwnProperty.call(tags, tag)) return;
        const near = Object.keys(tags).filter((k) => k.toLowerCase() === tag)[0];
        if (near) add(i, rule.label + ' "' + name + '": tag "' + near + '" must be written "' + tag + '".');
        else add(i, rule.label + ' "' + name + '" is missing the tag "' + tag + '".');
      });
      const own = (tag) => (Object.prototype.hasOwnProperty.call(tags, tag) ? tags[tag] : undefined);
      const val = (tag) => { const v = own(tag); return typeof v === 'string' ? v.trim() : v; };
      REQUIRED_TAGS.forEach((tag) => {
        const v = own(tag);
        if (v === undefined) return;
        if (typeof v !== 'string' || v.trim() === '') add(i, rule.label + ' "' + name + '": tag "' + tag + '" is empty.');
      });
      const env = val('env');
      if (typeof env === 'string' && env !== '') {
        if (ENVS.indexOf(env) === -1) add(i, rule.label + ' "' + name + '": tag "env" is "' + env + '" but must be one of ' + ENVS.join(', ') + '.');
        else if (nameEnv && nameEnv !== env) add(i, rule.label + ' "' + name + '": the name says env "' + nameEnv + '" but the tag env is "' + env + '".');
      }
      const cc = val('cost-center');
      if (typeof cc === 'string' && cc !== '' && !/^CC-\d{4}$/.test(cc)) add(i, rule.label + ' "' + name + '": tag "cost-center" is "' + cc + '" but must look like CC-1234.');
      const owner = val('owner');
      if (typeof owner === 'string' && owner !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(owner)) add(i, rule.label + ' "' + name + '": tag "owner" is "' + owner + '" but must be an email address like team@example.com.');
    }

    // ---- placement
    if (type === 'resourceGroup') {
      if (typeof r.location !== 'string' || !/^[a-z0-9]+$/.test(r.location)) add(i, rule.label + ' "' + name + '" needs a location in lowercase letters and digits, for example westeurope.');
    } else if (typeof r.resourceGroup !== 'string' || !r.resourceGroup) {
      add(i, rule.label + ' "' + name + '" needs a resourceGroup.');
    } else if (!groups.has(r.resourceGroup)) {
      add(i, rule.label + ' "' + name + '" points at resource group "' + r.resourceGroup + '", which is not in this file.');
    } else {
      const groupEnv = groups.get(r.resourceGroup);
      if (groupEnv && nameEnv && groupEnv !== nameEnv) add(i, rule.label + ' "' + name + '" says env "' + nameEnv + '" but its resource group "' + r.resourceGroup + '" says "' + groupEnv + '".');
    }
  });

  // The file has to describe all three kinds of resource.
  const present = new Set(resources.filter(isObject).map((r) => r.type));
  [['resourceGroup', 'a resource group'], ['webApp', 'a web app'], ['storageAccount', 'a storage account']].forEach(([t, label]) => {
    if (!present.has(t)) add(-1, 'The file must describe ' + label + ' (type "' + t + '").');
  });

  return problems;
}

module.exports = { checkCloud, envInName, ENVS, REQUIRED_TAGS, TYPES, NAME_RULES };
