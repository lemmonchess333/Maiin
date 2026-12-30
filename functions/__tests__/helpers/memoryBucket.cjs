// A Storage bucket held in memory: one object per path, each write a new
// generation, reads and deletes held to the generation asked for, as the
// Admin SDK's File is. `events` lists what reached it, in order.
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
        ...object,
      },
    ])
  );
  const hooks = {};
  const file = (path, options = {}) => {
    const self = {
      metadata: {},
      getMetadata: async () => {
        const found = files.get(path);
        if (!found) throw httpError(404);
        return [
          { size: String(found.bytes.length), ...found, bytes: undefined },
        ];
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
        if (String(preconditionOpts.ifGenerationMatch) !== held)
          throw httpError(412);
        const { metadata: custom, ...system } = metadata;
        const saved = {
          bytes,
          ...system,
          custom,
          generation: String(++generation),
        };
        files.set(path, saved);
        events.push(["save", path]);
        self.metadata = { generation: saved.generation };
        hooks.afterSave?.(saved);
      },
      delete: async () => {
        const found = files.get(path);
        if (!found) return;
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
  return { name, file, deleteFiles, files, events, hooks };
}

module.exports = { memoryBucket };
