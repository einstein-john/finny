const common = {
  ok: 'OK',
  cancel: 'Cancel',
  save: 'Save',
  delete: 'Delete',
  undo: 'Undo',
  retry: 'Retry',
  'offline.banner': "You're offline. Changes will sync when you reconnect.",
  'saved.as': 'Saved as {name}',
  'items.count': { one: '{count} item', other: '{count} items' },
} as const;

export default common;
