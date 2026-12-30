// Coordinates which top-level section owns network bandwidth & media prewarmers
// so inactive/hidden tabs never steal bandwidth or cause lag in the active view.

export type AppFocusSection =
  | 'home'
  | 'shorts'
  | 'books'
  | 'movies'
  | 'video'
  | 'menu'
  | 'other';

let activeSection: AppFocusSection = 'home';
const listeners = new Set<(section: AppFocusSection) => void>();
const sectionControllers = new Map<AppFocusSection, Set<AbortController>>();

export function getActiveFocusSection(): AppFocusSection {
  return activeSection;
}

export function isSectionFocused(section: AppFocusSection): boolean {
  return activeSection === section;
}

export function setActiveFocusSection(next: AppFocusSection): void {
  if (activeSection === next) return;
  const prev = activeSection;
  activeSection = next;

  // Abort background low-priority requests belonging to sections we just left
  const prevControllers = sectionControllers.get(prev);
  if (prevControllers) {
    prevControllers.forEach((ctrl) => {
      try {
        ctrl.abort();
      } catch {
        // ignore abort errors
      }
    });
    prevControllers.clear();
  }

  listeners.forEach((cb) => {
    try {
      cb(next);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function subscribeActiveFocusSection(
  cb: (section: AppFocusSection) => void
): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function registerSectionAbortController(
  section: AppFocusSection,
  controller: AbortController
): () => void {
  let set = sectionControllers.get(section);
  if (!set) {
    set = new Set();
    sectionControllers.set(section, set);
  }
  set.add(controller);
  return () => {
    set?.delete(controller);
  };
}
