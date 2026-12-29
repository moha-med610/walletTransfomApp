let workspaceSetup: Promise<void> | null = null;
let finishWorkspaceSetup: (() => void) | null = null;

export async function duringWorkspaceSetup<T>(operation: () => Promise<T>): Promise<T> {
  if (workspaceSetup) throw new Error('Workspace registration is already in progress');
  let finish!: () => void;
  workspaceSetup = new Promise<void>((resolve) => {
    finish = resolve;
  });
  finishWorkspaceSetup = finish;
  try {
    return await operation();
  } finally {
    finishWorkspaceSetup?.();
    workspaceSetup = null;
    finishWorkspaceSetup = null;
  }
}

export async function waitForWorkspaceSetup(): Promise<void> {
  await workspaceSetup;
}
