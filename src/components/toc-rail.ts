import { acquireDocumentDisposable } from '../modules/runtime/raii';
import {
  createTocRailPolicy,
  createTocRailState,
  nextTocRailState,
  type TocRailEvent,
  type TocRailState,
} from '../modules/toc/model';

type Cleanup = () => void;

function applyRailState(toc: HTMLElement, state: TocRailState, policy = createTocRailPolicy()): void {
  toc.classList.toggle(policy.visibleClass, state.visible);
  toc.classList.toggle(policy.dimmingClass, state.dimming);
}

export function initTocRail(doc: Document = document): () => void {
  return acquireDocumentDisposable(doc, 'toc-rail', () => {
    const policy = createTocRailPolicy();
    const toc = doc.querySelector<HTMLElement>(policy.rootSelector);
    const win = doc.defaultView;

    if (!toc || !win) {
      return null;
    }

    let state = createTocRailState();
    let hideTimer: ReturnType<typeof win.setTimeout> | undefined;

    const isDesktop = (): boolean => {
      const style = win.getComputedStyle(toc);
      return style.position === policy.desktopPosition && style.display !== 'none' && style.visibility !== 'hidden';
    };

    function clearHideTimer(): void {
      if (hideTimer === undefined) {
        return;
      }

      win.clearTimeout(hideTimer);
      hideTimer = undefined;
    }

    function transition(event: TocRailEvent): void {
      state = nextTocRailState(state, event);
      applyRailState(toc, state, policy);
    }

    function reveal(event: TocRailEvent): void {
      if (!isDesktop()) {
        transition('compact');
        return;
      }

      clearHideTimer();
      transition(event);
    }

    function scheduleHide(): void {
      clearHideTimer();

      if (!isDesktop()) {
        transition('compact');
        return;
      }

      hideTimer = win.setTimeout(() => {
        hideTimer = undefined;
        transition('hide-timeout');
      }, 1400);
    }

    const handleMouseEnter = () => {
      reveal('hover-enter');
    };

    const handleMouseLeave = () => {
      transition('hover-leave');
      scheduleHide();
    };

    const handleFocusIn = () => {
      reveal('focus-in');
    };

    const handleFocusOut = () => {
      transition('focus-out');
      scheduleHide();
    };

    const handleScroll = () => {
      reveal('scroll');
      if (!state.hovering && !state.focused) {
        scheduleHide();
      }
    };

    toc.addEventListener('mouseenter', handleMouseEnter);
    toc.addEventListener('mouseleave', handleMouseLeave);
    toc.addEventListener('focusin', handleFocusIn);
    toc.addEventListener('focusout', handleFocusOut);
    win.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      clearHideTimer();
      toc.removeEventListener('mouseenter', handleMouseEnter);
      toc.removeEventListener('mouseleave', handleMouseLeave);
      toc.removeEventListener('focusin', handleFocusIn);
      toc.removeEventListener('focusout', handleFocusOut);
      win.removeEventListener('scroll', handleScroll);
    };
  });
}
