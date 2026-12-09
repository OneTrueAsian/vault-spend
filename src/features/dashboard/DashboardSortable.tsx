import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { DragDropProvider, DragOverlay, KeyboardSensor, PointerSensor, useDragDropManager, type DragEndEvent, type DragOverEvent } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { SortableKeyboardPlugin } from "@dnd-kit/dom/sortable";
import { Accessibility, PointerActivationConstraints, type DragDropManagerInput } from "@dnd-kit/dom";
import type { WidgetId } from "../../shared/lib/dashboardLayout";
import { moveToSlotOf } from "./widgetOrder";

// Grip-only drag and drop for the dashboard cards (VS-151). The grip is the only thing that starts a drag.
// The live order while a card is held lives here, in React state: hovering updates it, the Dashboard draws its
// cards from it (children is a function of the order to draw), and the library is stopped from moving any card on
// screen itself (its sorting plugin is left out below), so React's tree and the page never disagree, including when
// a card moves between the top row and the grid. The order is saved once, when a card is dropped inside the list. Esc, a
// cancelled drag and a drop outside the list put everything back and save nothing.

type IsHidden = (id: WidgetId) => boolean;

// Mouse and pen start after 5 px of movement; touch needs a short press so the page still scrolls.
export const pointerActivation = (event: PointerEvent) =>
  event.pointerType === "touch"
    ? [new PointerActivationConstraints.Delay({ value: 220, tolerance: 8 })]
    : [new PointerActivationConstraints.Distance({ value: 5 })];
const sensors = [PointerSensor.configure({ activationConstraints: pointerActivation }), KeyboardSensor];

// The library's own screen-reader text ("Draggable item ... was dropped over ...") is dropped; the Dashboard
// speaks "Moved <label> to position <N> of <M>." through its own live region instead.
type PluginList = NonNullable<DragDropManagerInput["plugins"]>;
const plugins = (defaults: Exclude<PluginList, (...args: never[]) => unknown>) => defaults.filter((p) => p !== Accessibility);

// The library's default sortable plugins are the keyboard plugin and the optimistic sorting plugin. The second one
// moves the real card nodes on every hover, which React then disagrees with, so only the keyboard plugin is kept.
const cardPlugins = [SortableKeyboardPlugin];

type CollisionDetector = NonNullable<Parameters<typeof useSortable>[0]["collisionDetector"]>;

// The card the pointer is over is the target; failing that, the card whose centre is nearest the held card's centre
// (the library's own closestCenter is not re-exported by the packages the app depends on, and corner-based detection
// flickers). The drag shape is as big as the held card, so its centre alone can sit over a neighbour while the pointer
// is over another card; the pointer stage keeps the target under the pointer. Never null for a card with a shape,
// which is why "dropped outside the list" is decided from the pointer position, not from the target.
export const closestCenter: CollisionDetector = ({ dragOperation, droppable }) => {
  if (!droppable.shape) return null;
  const pointer = dragOperation.position.current;
  const from = dragOperation.shape?.current.center ?? pointer;
  const distance = Math.hypot(droppable.shape.center.x - from.x, droppable.shape.center.y - from.y);
  // The library's enum values: type 0 = plain collision, 2 = pointer intersection; priority 2 = normal, 3 = high.
  if (droppable.shape.containsPoint(pointer)) return { id: droppable.id, value: 1 / distance, type: 2, priority: 3 };
  return { id: droppable.id, value: 1 / distance, type: 0, priority: 2 };
};

export function pointInRect(point: { x: number; y: number }, rect: { left: number; right: number; top: number; bottom: number }): boolean {
  return point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
}

/** The classes a card carries while it is the one being held: dimmed, and outlined as the spot it will land on. */
export function dragClasses(api: { isDragging: boolean }): string {
  return api.isDragging ? " dashboard-widget-dragging dashboard-drop-target" : "";
}

// A drag in flight has to end when dragging is switched off (Customize left), when the card being held is no
// longer one of the visible cards (removed with the cross), or when the saved order changed under it (a preset
// applied, the layout reloaded).
export function shouldCancelDrag(s: { dragging: boolean; sourceId: unknown; disabled: boolean; visible: WidgetId[]; orderChanged: boolean }): boolean {
  if (!s.dragging) return false;
  return s.disabled || s.orderChanged || !s.visible.includes(s.sourceId as WidgetId);
}

// The one drag in flight: the order of the saved layout when it began, and whether the guard already stopped it.
interface Session {
  startKey: string | null;
  cancelled: boolean;
}

// Renders nothing. Stops a running drag as cancelled (nothing is saved) when shouldCancelDrag says so. It runs on
// derived values only, so a parent that re-renders with a new isHidden function does not re-run it, and it never
// stops the same drag twice.
function CancelGuard({ disabled, visibleKey, orderKey, session, onCancelled }: {
  disabled: boolean;
  visibleKey: string;
  orderKey: string;
  session: { current: Session };
  onCancelled: () => void;
}) {
  const manager = useDragDropManager();
  useEffect(() => {
    if (!manager || session.current.cancelled) return;
    const { dragOperation } = manager;
    const visible = JSON.parse(visibleKey) as WidgetId[];
    const orderChanged = session.current.startKey !== null && session.current.startKey !== orderKey;
    if (shouldCancelDrag({ dragging: dragOperation.status.dragging, sourceId: dragOperation.source?.id, disabled, visible, orderChanged })) {
      session.current.cancelled = true;
      manager.actions.stop({ canceled: true });
      onCancelled();
    }
  }, [manager, disabled, visibleKey, orderKey, session, onCancelled]);
  return null;
}

interface SortableState {
  disabled: boolean;
  isHidden: IsHidden;
  labelOf: (id: WidgetId) => string;
  /** The visible cards in the order they are drawn now (the live order while a card is held). */
  visible: WidgetId[];
  /** The id of the hidden text that says how to move a card with the keyboard. */
  hintId: string;
}
const SortableStateContext = createContext<SortableState | null>(null);

export function DashboardSortable(props: {
  order: WidgetId[];
  disabled: boolean;
  isHidden: IsHidden;
  labelOf: (id: WidgetId) => string;
  /** The list the cards sit in. Letting go outside it puts the card back. */
  listRef: RefObject<HTMLElement | null>;
  onCommit: (next: WidgetId[], movedId: WidgetId) => void;
  /** Draws the cards in the order given: the saved order, or the live order while a card is held. */
  children: (order: WidgetId[]) => ReactNode;
}) {
  const { order, disabled, isHidden, labelOf, listRef, onCommit, children } = props;
  // Null while nothing is held. The ref is read by the drag handlers, which can run several times between renders.
  const [live, setLive] = useState<WidgetId[] | null>(null);
  const liveRef = useRef<WidgetId[] | null>(null);
  const session = useRef<Session>({ startKey: null, cancelled: false });
  // The list's rectangle when the drag began, and how far the page and its scrolling parents were scrolled then. The
  // list can move while a card is held (the hero row appears or goes), so a pointer over either this or the rectangle
  // at release counts as over the list. The start rectangle is in viewport coordinates, so at release it is moved by
  // the scrolling since the start (autoscroll or the wheel while a card is held).
  const start = useRef<{ rect: DOMRect; scroll: { x: number; y: number } } | null>(null);

  const orderKey = JSON.stringify(order);
  const visibleKey = JSON.stringify(order.filter((w) => !isHidden(w)));
  const latest = useRef({ order, orderKey, isHidden, onCommit });
  useEffect(() => {
    latest.current = { order, orderKey, isHidden, onCommit };
  });

  const drawn = live ?? order;
  const hintId = useId();
  const state = useMemo(
    () => ({ disabled, isHidden, labelOf, visible: drawn.filter((w) => !isHidden(w)), hintId }),
    [disabled, isHidden, labelOf, drawn, hintId],
  );

  const reset = useCallback(() => {
    liveRef.current = null;
    setLive(null);
  }, []);

  function handleDragStart() {
    session.current = { startKey: latest.current.orderKey, cancelled: false };
    const list = listRef.current;
    start.current = list ? { rect: list.getBoundingClientRect(), scroll: scrolledBy(list) } : null;
  }

  function handleDragOver(event: DragOverEvent) {
    const { source, target } = event.operation;
    if (session.current.cancelled || !source || !target) return;
    const current = liveRef.current ?? latest.current.order;
    // Held above every card means first. The cards reflow when a move is made, so the pointer can find itself over
    // empty space above them, where the nearest card to it is no better than a guess (the hero row going away does it).
    const targetId = heldAboveEveryCard(event, listRef.current, start.current) ? current.find((w) => !latest.current.isHidden(w)) ?? target.id : target.id;
    if (source.id === targetId) return;
    const next = moveToSlotOf(current, source.id as WidgetId, targetId as WidgetId, latest.current.isHidden);
    if (next === current) return;
    liveRef.current = next;
    setLive(next);
  }

  function handleDragEnd(event: DragEndEvent) {
    const finished = liveRef.current;
    const wasCancelled = session.current.cancelled;
    // `cancelled` stays set until the next drag starts: the library only goes idle a moment after it has told us the drag
    // ended, and the guard must not stop the same drag a second time in between.
    session.current = { startKey: null, cancelled: wasCancelled };
    const id = event.operation.source?.id as WidgetId | undefined;
    if (!event.canceled && !wasCancelled && finished && id !== undefined && JSON.stringify(finished) !== latest.current.orderKey && releasedInList(event, listRef, start.current)) {
      latest.current.onCommit(finished, id);
    }
    reset();
  }

  return (
    <SortableStateContext.Provider value={state}>
      <DragDropProvider sensors={sensors} plugins={plugins} onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd}>
        <CancelGuard disabled={disabled} visibleKey={visibleKey} orderKey={orderKey} session={session} onCancelled={reset} />
        {children(drawn)}
        {!disabled && <span id={hintId} className="sr-only">Press Space, then the arrow keys, then Space to drop. Press Escape to cancel.</span>}
        <DragOverlay>{(source) => <div className="dashboard-drag-preview">{labelOf(source.id as WidgetId)}</div>}</DragOverlay>
      </DragDropProvider>
    </SortableStateContext.Provider>
  );
}

// Was the card let go over the list? A keyboard drop has no pointer, so it always counts. A missing list or
// position counts as outside, which is the safe answer (nothing is saved).
function releasedInList(event: DragEndEvent, listRef: RefObject<HTMLElement | null>, start: { rect: DOMRect; scroll: { x: number; y: number } } | null): boolean {
  if (event.operation.activatorEvent?.type === "keydown") return true;
  const list = listRef.current;
  const rect = list?.getBoundingClientRect();
  const point = event.operation.position?.current;
  if (!point) return false;
  if (rect && pointInRect(point, rect)) return true;
  if (!start || !list) return false;
  // Content that was scrolled further now sits higher (or further left) in the viewport by the same amount.
  const now = scrolledBy(list);
  const dx = now.x - start.scroll.x;
  const dy = now.y - start.scroll.y;
  return pointInRect(point, { left: start.rect.left - dx, right: start.rect.right - dx, top: start.rect.top - dy, bottom: start.rect.bottom - dy });
}

// Is the pointer over the list's own area (now, or where it was when the drag began, as the list can move while a card
// is held) but above the top of the topmost card? A keyboard drag has no pointer, so never.
function heldAboveEveryCard(event: DragOverEvent, list: HTMLElement | null, start: { rect: DOMRect } | null): boolean {
  const point = event.operation.position?.current;
  if (!list || !point || event.operation.activatorEvent?.type === "keydown" || typeof list.querySelectorAll !== "function") return false;
  const tops = Array.from(list.querySelectorAll("[data-widget-id]"), (el) => el.getBoundingClientRect().top);
  if (tops.length === 0) return false;
  const inList = pointInRect(point, list.getBoundingClientRect()) || (start !== null && pointInRect(point, start.rect));
  return inList && point.y < Math.min(...tops);
}

// How far the page and every scrolling parent of the element are scrolled, summed. An element that does not scroll
// reads 0, so there is no need to work out which parents scroll. The root element is skipped: its scroll is the
// window's, already counted above.
function scrolledBy(element: HTMLElement): { x: number; y: number } {
  let x = window.scrollX;
  let y = window.scrollY;
  for (let el = element.parentElement; el && el !== document.documentElement; el = el.parentElement) {
    x += el.scrollLeft;
    y += el.scrollTop;
  }
  return { x, y };
}

interface CardApi {
  /** Spread on the grip button. Empty when dragging is off or the card is hidden. */
  gripProps: Record<string, unknown>;
  /** Put on the card's own element (the one carrying data-widget-id) so the library can track it. */
  cardRef: (element: Element | null) => void;
  isDragging: boolean;
}

const inertApi: CardApi = { gripProps: {}, cardRef: () => {}, isDragging: false };

// Every card goes through ActiveCard, so turning Customize on or off or hiding a card never changes the element
// type around its contents (they keep their state). A card that cannot be dragged is registered as disabled; a
// hidden one takes the slot after the last visible card so the visible slots stay 0..n-1.
export function SortableCard({ id, children }: { id: WidgetId; children: (api: CardApi) => ReactNode }) {
  const state = useContext(SortableStateContext);
  if (!state) return <>{children(inertApi)}</>;
  return <ActiveCard id={id} state={state}>{children}</ActiveCard>;
}

function ActiveCard({ id, state, children }: { id: WidgetId; state: SortableState; children: (api: CardApi) => ReactNode }) {
  const hiddenCard = state.isHidden(id);
  const inactive = state.disabled || hiddenCard;
  const { ref, handleRef, isDragging } = useSortable({
    id,
    index: hiddenCard ? state.visible.length : state.visible.indexOf(id),
    disabled: inactive,
    plugins: cardPlugins,
    collisionDetector: closestCenter,
  });
  return (
    <>
      {children({
        gripProps: inactive
          ? {}
          : {
              ref: handleRef,
              "aria-roledescription": "sortable card handle",
              "aria-label": `Reorder ${state.labelOf(id)}`,
              "aria-describedby": state.hintId,
            },
        cardRef: ref,
        isDragging: inactive ? false : isDragging,
      })}
    </>
  );
}
