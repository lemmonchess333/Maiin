// A Storage bucket held in memory: one object per path, each write a new
// generation, reads and deletes held to the generation asked for, as the
// Admin SDK's File is. `custom` is an object's own metadata: setting a key to
// null takes it off, and a copy carries it, its download token included.
// `events` lists what reached it, in order.
function httpError(code) {
  return Object.assign(new Error(`HTTP ${code}`), { code });
}

function memoryBucket(name, objects = {}) {
  let generation = 100;
  const events = [];
  const files = new Map(
    Object.entries(objects).map(([path, object]) => [
      path,
      {
        generation: String(++generation),
        contentType: "image/jpeg",
        timeCreated: new Date().toISOString(),
        ...object,
      },
    ])
  );
  const hooks = {};
  const metadataOf = ({ bytes, custom, ...system }) => ({
    size: String(bytes.length),
    ...system,
    custom,
    metadata: custom,
  });
  const file = (path, options = {}) => {
    const self = {
      name: path,
      metadata: {},
      getMetadata: async () => {
        const found = files.get(path);
        if (!found) throw httpError(404);
        self.metadata = metadataOf(found);
        return [self.metadata];
      },
      setMetadata: async ({ metadata }) => {
        hooks.beforeSetMetadata?.(path);
        const found = files.get(path);
        if (!found) throw httpError(404);
        const custom = Object.fromEntries(
          Object.entries({ ...found.custom, ...metadata }).filter(
            ([, value]) => value !== null
          )
        );
        files.set(path, { ...found, custom });
        events.push(["setMetadata", path]);
      },
      copy: async (to) => {
        hooks.beforeCopy?.(path);
        const found = files.get(path);
        if (!found) throw httpError(404);
        files.set(to.name, {
          ...found,
          custom: { ...found.custom },
          generation: String(++generation),
          timeCreated: new Date().toISOString(),
        });
        events.push(["copy", path, to.name]);
      },
      download: async () => {
        events.push(["download", path]);
        const found = files.get(path);
        if (
          !found ||
          (options.generation && options.generation !== found.generation)
        )
          throw httpError(404);
        hooks.afterDownload?.();
        return [found.bytes];
      },
      save: async (bytes, { metadata, preconditionOpts }) => {
        hooks.beforeSave?.();
        const held = files.get(path)?.generation ?? "0";
        if (
          preconditionOpts &&
          String(preconditionOpts.ifGenerationMatch) !== held
        )
          throw httpError(412);
        const { metadata: custom, ...system } = metadata;
        const saved = {
          bytes: Buffer.from(bytes),
          ...system,
          custom,
          generation: String(++generation),
          timeCreated: new Date().toISOString(),
        };
        files.set(path, saved);
        events.push(["save", path]);
        self.metadata = { generation: saved.generation };
        hooks.afterSave?.(saved);
      },
      delete: async ({ ignoreNotFound = false } = {}) => {
        const found = files.get(path);
        if (!found) {
          if (ignoreNotFound) return;
          throw httpError(404);
        }
        if (options.generation && options.generation !== found.generation)
          throw httpError(412);
        events.push(["delete", path]);
        files.delete(path);
      },
    };
    return self;
  };
  const deleteFiles = async ({ prefix }) => {
    if (hooks.beforeDeleteFiles) hooks.beforeDeleteFiles(prefix);
    events.push(["deleteFiles", prefix]);
    for (const path of [...files.keys()])
      if (path.startsWith(prefix)) files.delete(path);
  };
  const getFiles = async ({ prefix }) => [
    await Promise.all(
      [...files.keys()]
        .filter((path) => path.startsWith(prefix))
        .map(async (path) => {
          const found = file(path);
          await found.getMetadata();
          return found;
        })
    ),
  ];
  return { name, file, deleteFiles, getFiles, files, events, hooks };
}

module.exports = { memoryBucket };
