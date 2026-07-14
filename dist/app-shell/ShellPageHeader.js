import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { SearchInput as SearchInputComponent, ActionButton } from 'my-react-kit/components';
import { ICON_GLYPH_PX } from 'my-react-kit';
/**
 * How long the "no registered page" DEV warning waits before firing. Long enough
 * to outlast a backing query + its `useDynamicPages` registration commit on a
 * hard-load / deep-link (so a data-driven crumb that registers late never
 * false-positives), short enough that a genuine config bug still surfaces
 * promptly. DEV-only; never runs in production.
 */
const UNREGISTERED_ROUTE_WARN_DELAY_MS = 1500;
/**
 * Resolve the breadcrumb chain for a pathname. PURE — a function of the URL
 * pathname plus the static `roots` tree and the runtime `dynamicByParent` map.
 * At each level it merges the parent's dynamic children into the candidate pool,
 * picks the longest route that prefixes the pathname, then descends via that
 * entry's `subPages`. Stops at a leaf with no further match.
 */
export function findActiveChain(roots, pathname, dynamicByParent) {
    const chain = [];
    let pool = roots;
    // The parent route whose dynamic children merge into the next level. '' keys
    // the top-level dynamic registrations (parent is the shell root).
    let parentKey = '';
    while (true) {
        const dynamicHere = dynamicByParent[parentKey] ?? [];
        const merged = [...pool, ...dynamicHere];
        let best;
        for (const entry of merged) {
            if (pathname === entry.route ||
                (entry.route !== '/' && pathname.startsWith(entry.route + '/'))) {
                if (best === undefined || entry.route.length > best.route.length) {
                    best = entry;
                }
            }
        }
        if (best === undefined)
            break;
        chain.push({ entry: best, siblings: merged });
        parentKey = best.route;
        pool = best.subPages ?? [];
        if (pool.length === 0 && !(parentKey in dynamicByParent))
            break;
    }
    return chain;
}
function isCollapsibleAction(item) {
    if (typeof item === 'function')
        return true;
    if (typeof item === 'string')
        return item !== 'search';
    return item.action !== 'search';
}
/** Builds the one button a collapsible item renders as — shared by the
 *  always-visible inline row and the mobile "more actions" dropdown, so the two
 *  never drift apart. */
function renderPageHeaderAction(item) {
    if (typeof item === 'function') {
        return item();
    }
    if (typeof item === 'string') {
        return _jsx(ActionButton, { action: item, size: "md" });
    }
    if (item.action) {
        const presetAction = item;
        return (_jsx(ActionButton, { action: presetAction.action, onClick: presetAction.onClick, label: presetAction.label, showEmoji: presetAction.showEmoji, tone: presetAction.tone, size: presetAction.size ?? 'md', layout: presetAction.layout, disabled: presetAction.disabled, hint: presetAction.hint }));
    }
    const iconAction = item;
    return (_jsx(ActionButton, { icon: iconAction.icon, onClick: iconAction.onClick, label: iconAction.label, showEmoji: iconAction.showEmoji, tone: iconAction.tone, size: iconAction.size ?? 'md', layout: iconAction.layout, disabled: iconAction.disabled, hint: iconAction.hint }));
}
/**
 * Renders the page-header band: breadcrumbs (optional leading hamburger), the
 * actions cluster, the search input, and an optional pinned tabs row.
 */
export function ShellPageHeaderUI(props) {
    const { spec, shell, showMenuButton, onOpenMenu } = props;
    const config = shell.config;
    const pathname = useRouterState({ select: s => s.location.pathname });
    const chain = useMemo(() => findActiveChain(config.pages, pathname, shell.dynamicPages), [config.pages, pathname, shell.dynamicPages]);
    const leaf = chain.at(-1);
    // The resolved leaf truly matches the current path (not just an ancestor).
    const leafMatchesPath = leaf !== undefined && leaf.entry.route === pathname;
    // DEV warning when the route resolves to no registered leaf: the breadcrumb
    // can only show ancestors, never this page. Exempt: dynamic parents (the child
    // is transient/data-driven, not a config bug) and the site root (a chrome-only
    // header at "/" is the correct pattern since registering "/" as a page now
    // throws).
    //
    // DEFERRED so a transient load race doesn't false-positive: a page that
    // registers its own crumb via `useDynamicPages` after a backing query resolves
    // legitimately has no leaf for the first render(s) of a hard-load / deep-link —
    // nothing is registered under its parent yet. We arm a timer instead of warning
    // synchronously; when the registration finally commits, `shell.dynamicPages`
    // (an effect dep) changes, this effect re-runs, and the cleanup clears the
    // pending timer before it fires. A genuine config bug never resolves, so the
    // timer survives and the warning still surfaces (just after the settle window).
    useEffect(() => {
        if (!import.meta.env.DEV)
            return;
        if (leafMatchesPath)
            return;
        if (leaf && leaf.entry.route in shell.dynamicPages)
            return;
        if (!leaf && pathname === '/')
            return;
        const ancestor = leaf ? leaf.entry.route : '(none)';
        const timer = setTimeout(() => {
            console.warn(`[AppShell] No registered page for "${pathname}" (nearest ancestor: ${ancestor}). ` +
                'Register it in shell config `pages` or via useDynamicPages.');
        }, UNREGISTERED_ROUTE_WARN_DELAY_MS);
        return () => clearTimeout(timer);
    }, [pathname, leafMatchesPath, leaf, shell.dynamicPages]);
    const alertAction = shell.pageAlertSpec;
    const hideOther = alertAction?.hideOtherActions === true;
    const visibleActions = hideOther ? undefined : spec.actions;
    const hasActions = (visibleActions?.length ?? 0) > 0 || alertAction !== null;
    // Mobile (<1024px) collapses every action button into one "more actions"
    // dropdown — see the `CollapsibleAction` comment above for what does and
    // doesn't qualify. Search inputs stay inline at every breakpoint.
    const collapsibleActions = (visibleActions ?? []).filter(isCollapsibleAction);
    const moreActionsLabel = config.labels?.more?.();
    const className = spec.className
        ? `mrs-page-header ${spec.className}`
        : 'mrs-page-header';
    const border = config.shellPageHeader?.border ?? true;
    return (_jsxs("div", { className: className, "data-border": border, children: [_jsxs("div", { className: "mrs-page-header__row", children: [_jsx(Breadcrumbs, { chain: chain, shell: shell, spec: spec, leafMatchesPath: leafMatchesPath, showMenuButton: showMenuButton, onOpenMenu: onOpenMenu }), hasActions ? (_jsxs("div", { className: "mrs-page-header__actions", children: [alertAction ? (_jsxs("span", { className: `mrs-page-header__error-action mrs-page-header__error-action--${alertAction.tone}`, children: [shell.config.renderIcon('alert', 16), _jsx("span", { className: "mrs-page-header__error-label", children: alertAction.label })] })) : null, visibleActions?.map((actionItem, i) => {
                                if (actionItem === 'search') {
                                    return _jsx(SearchInputComponent, { style: { backgroundColor: 'transparent' } }, i);
                                }
                                if (typeof actionItem === 'object' && actionItem !== null && actionItem.action === 'search') {
                                    const { action, ...searchProps } = actionItem;
                                    return _jsx(SearchInputComponent, { style: { backgroundColor: 'transparent', ...searchProps.style }, ...searchProps }, i);
                                }
                                // Every remaining shape is a button — rendered inline here (hidden on
                                // mobile via CSS) and again, collapsed, in the dropdown below.
                                return (_jsx("span", { className: "mrs-page-header__action-inline", children: renderPageHeaderAction(actionItem) }, i));
                            }), collapsibleActions.length > 0 ? (_jsx("div", { className: "mrs-page-header__actions-menu", children: _jsxs(DropdownMenu.Root, { children: [_jsx(DropdownMenu.Trigger, { asChild: true, children: _jsx(ActionButton, { action: "more", "aria-label": moreActionsLabel, size: "md" }) }), _jsx(DropdownMenu.Portal, { children: _jsx(DropdownMenu.Content, { className: "mrs-page-header__actions-menu-content", align: "end", children: collapsibleActions.map((actionItem, i) => (_jsx(DropdownMenu.Item, { asChild: true, children: renderPageHeaderAction(actionItem) }, i))) }) })] }) })) : null] })) : null, (!hideOther && spec.search) ? _jsx(HeaderSearchInput, { slot: spec.search, shell: shell }) : null] }), spec.tabs ? (_jsx("div", { className: "mrs-page-header__tabs", children: spec.tabs() })) : null] }));
}
/** Default middle-collapse: keep the first crumb + the last two (incl. leaf). */
const DEFAULT_BREADCRUMB_COLLAPSE = {
    leading: 1,
    trailing: 2,
};
/**
 * Collapse the middle of a long chain. With `collapse === false`, every level is
 * shown. Otherwise, when the chain has more than `leading + trailing` levels, the
 * middle ones fold into a single overflow slot. `trailing` is clamped to ≥ 1 so the
 * leaf always survives, `leading` to ≥ 0.
 */
function buildCrumbSlots(chain, collapse) {
    const all = chain.map((level, index) => ({
        kind: 'level',
        level,
        index,
    }));
    if (collapse === false)
        return all;
    const leading = Math.max(0, collapse?.leading ?? DEFAULT_BREADCRUMB_COLLAPSE.leading);
    const trailing = Math.max(1, collapse?.trailing ?? DEFAULT_BREADCRUMB_COLLAPSE.trailing);
    if (chain.length <= leading + trailing)
        return all;
    const hidden = chain.slice(leading, chain.length - trailing);
    return [
        ...all.slice(0, leading),
        { kind: 'overflow', hidden },
        ...all.slice(chain.length - trailing),
    ];
}
function Breadcrumbs(props) {
    const { chain, shell, spec, leafMatchesPath, showMenuButton, onOpenMenu } = props;
    const config = shell.config;
    const homeLabel = config.labels?.home?.();
    const upLabel = config.labels?.up?.();
    const navLabel = config.labels?.breadcrumb?.();
    const openMenuLabel = config.labels?.openMenu?.();
    // Drop access-hidden ancestor levels (`PageEntry.hideCrumb()` returns true). The
    // leaf (current page) is never hidden, so the rendered trail can't go empty; the
    // hidden level stays in the chain for descent, so its descendants stay navigable.
    const visibleChain = chain.filter((level, i) => {
        const isLeaf = i === chain.length - 1;
        return isLeaf || level.entry.hideCrumb?.() !== true;
    });
    const lastIndex = visibleChain.length - 1;
    // The spec title overrides only the leaf label, and only when the resolved
    // leaf is the current page (Hard Rule #2: title never adds a level).
    const leafOverride = spec.title && leafMatchesPath ? spec.title() : undefined;
    const slots = buildCrumbSlots(visibleChain, config.shellPageHeader?.breadcrumbCollapse);
    // "Up one level": the previous visible crumb's route, or home when the
    // current page is a top-level entry. Hidden on the home route itself
    // (an empty chain), where there is no level above to go up to.
    const upRoute = visibleChain.length === 0
        ? undefined
        : visibleChain.length === 1
            ? '/'
            : visibleChain[visibleChain.length - 2].entry.route;
    return (_jsxs("nav", { className: "mrs-breadcrumbs", "aria-label": navLabel, children: [showMenuButton ? (_jsx("button", { type: "button", className: "mrs-page-header__hamburger", "aria-label": openMenuLabel, onClick: onOpenMenu, children: config.renderIcon('menu', 20) })) : null, _jsx(Link, { to: "/", className: "mrs-breadcrumbs__home", title: homeLabel, children: config.renderIcon('home', ICON_GLYPH_PX.sm) }), upRoute !== undefined ? (_jsx(Link, { to: upRoute, className: "mrs-breadcrumbs__up", title: upLabel, "aria-label": upLabel, children: config.renderIcon('arrowUp', ICON_GLYPH_PX.sm) })) : null, slots.map(slot => {
                const chevron = (_jsx("span", { className: "mrs-breadcrumbs__chevron", children: config.renderIcon('chevronRight', 14) }));
                if (slot.kind === 'overflow') {
                    return (_jsxs("span", { className: "mrs-breadcrumbs__crumb", children: [chevron, _jsx(OverflowCrumb, { shell: shell, hidden: slot.hidden })] }, "overflow"));
                }
                const { level, index } = slot;
                const isLeaf = index === lastIndex;
                const label = isLeaf && leafOverride !== undefined
                    ? leafOverride
                    : level.entry.label();
                const visibleSiblings = level.siblings.filter(s => s.id === level.entry.id || s.hideFromSiblings?.() !== true);
                return (_jsxs("span", { className: "mrs-breadcrumbs__crumb", children: [chevron, isLeaf ? (visibleSiblings.length > 1 ? (_jsx(LeafDropdown, { shell: shell, label: label, siblings: visibleSiblings, selectedId: level.entry.id })) : (_jsx("span", { className: "mrs-breadcrumbs__leaf", title: label, children: _jsx("span", { className: "mrs-breadcrumbs__label", children: label }) }))) : level.entry.disableCrumbLink?.() ? (_jsx("span", { className: "mrs-breadcrumbs__link", title: label, children: _jsx("span", { className: "mrs-breadcrumbs__label", children: label }) })) : (_jsx(Link, { to: level.entry.route, className: "mrs-breadcrumbs__link", title: label, children: _jsx("span", { className: "mrs-breadcrumbs__label", children: label }) }))] }, level.entry.id));
            })] }));
}
/**
 * The "…" placeholder standing in for the collapsed middle of a long chain. Opens a
 * dropdown listing the hidden ancestor crumbs, each a link back up the chain.
 */
function OverflowCrumb(props) {
    const { shell, hidden } = props;
    const navigate = useNavigate();
    const moreLabel = shell.config.labels?.more?.();
    return (_jsxs(DropdownMenu.Root, { children: [_jsx(DropdownMenu.Trigger, { asChild: true, children: _jsx("button", { type: "button", className: "mrs-breadcrumbs__overflow", "aria-label": moreLabel, children: "\u2026" }) }), _jsx(DropdownMenu.Portal, { children: _jsx(DropdownMenu.Content, { className: "mrs-breadcrumbs__menu", children: hidden.map(level => (_jsxs(DropdownMenu.Item, { className: "mrs-breadcrumbs__menu-item", disabled: level.entry.disableCrumbLink?.() === true, onSelect: () => navigate({ to: level.entry.route }), children: [shell.config.renderIcon(level.entry.icon, 16), level.entry.label()] }, level.entry.id))) }) })] }));
}
function LeafDropdown(props) {
    const { shell, label, siblings, selectedId } = props;
    const navigate = useNavigate();
    return (_jsxs(DropdownMenu.Root, { children: [_jsx(DropdownMenu.Trigger, { asChild: true, children: _jsxs("button", { type: "button", className: "mrs-breadcrumbs__leaf", title: label, children: [_jsx("span", { className: "mrs-breadcrumbs__label", children: label }), _jsx("span", { className: "mrs-breadcrumbs__caret", children: shell.config.renderIcon('chevronDown', 16) })] }) }), _jsx(DropdownMenu.Portal, { children: _jsx(DropdownMenu.Content, { className: "mrs-breadcrumbs__menu", children: siblings.map(s => (_jsxs(DropdownMenu.Item, { className: "mrs-breadcrumbs__menu-item", "data-current": s.id === selectedId, onSelect: () => navigate({ to: s.route }), children: [shell.config.renderIcon(s.icon, 16), s.label()] }, s.id))) }) })] }));
}
function HeaderSearchInput(props) {
    const { slot, shell } = props;
    const [value, setValue] = useState(slot.initialValue ?? '');
    const placeholder = slot.placeholder?.();
    return (_jsxs("div", { className: "mrs-page-header__search", children: [_jsx("span", { className: "mrs-page-header__search-icon", children: shell.config.renderIcon('search', 16) }), _jsx("input", { type: "search", className: "mrs-page-header__search-input", style: { backgroundColor: 'transparent', ...slot.style }, value: value, placeholder: placeholder, onInput: e => {
                    const next = e.currentTarget.value;
                    setValue(next);
                    slot.onChange(next);
                } })] }));
}
