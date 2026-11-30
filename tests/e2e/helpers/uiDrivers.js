import { fireEvent, screen, waitFor, within } from "@testing-library/react";

/**
 * Escapes regex meta-characters in plain strings.
 */
function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Builds a locale-tolerant RegExp for pt-BR or dot-decimal numbers.
 * Example: ptBrNumberRegex(1234.56, 2) matches "1.234,56", "1234,56", "1234.56".
 */
export function ptBrNumberRegex(num, decimals = 2) {
  const fixed = Number(num).toFixed(decimals);
  const [intPart, decPart] = fixed.split(".");
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, "\\.?");
  if (decimals === 0 || !decPart) {
    return new RegExp(`(^|[^0-9])${groupedInt}(?![0-9])`);
  }
  const trimmedDec = decPart.replace(/0+$/, "");
  const decVariants =
    trimmedDec.length > 0 && trimmedDec.length < decPart.length
      ? `(?:${escapeRegExp(decPart)}|${escapeRegExp(trimmedDec)})`
      : escapeRegExp(decPart);
  return new RegExp(`${groupedInt}[,.]${decVariants}`);
}

export function expectNumberDisplayed(container, num, decimals = 2) {
  const regex = ptBrNumberRegex(num, decimals);
  const scope = within(container || document.body);
  const matches = scope.getAllByText(regex);
  if (matches.length === 0) {
    throw new Error(`Expected number matching ${regex} to be displayed`);
  }
  return matches;
}

export function expectCurrencyDisplayed(container, value) {
  const numPart = ptBrNumberRegex(Math.abs(value), 2).source;
  const sign = value < 0 ? "-\\s*" : "";
  const regex = new RegExp(`${sign}R\\$\\s*${numPart}`);
  const scope = within(container || document.body);
  const matches = scope.getAllByText(regex);
  if (matches.length === 0) {
    throw new Error(`Expected BRL currency matching ${regex} to be displayed`);
  }
  return matches;
}

/**
 * Dispatches full pointer/mouse/focus/click sequence so Radix UI primitives
 * (TabsTrigger onMouseDown, DropdownMenuTrigger onPointerDown, SelectTrigger)
 * and standard buttons activate reliably in jsdom.
 */
export function triggerPointerClick(element) {
  if (!element) {
    throw new Error("triggerPointerClick: target element not found");
  }
  fireEvent.pointerDown(element, { button: 0, ctrlKey: false });
  fireEvent.mouseDown(element, { button: 0, ctrlKey: false });
  fireEvent.focus(element);
  fireEvent.pointerUp(element, { button: 0, ctrlKey: false });
  fireEvent.mouseUp(element, { button: 0, ctrlKey: false });
  fireEvent.click(element, { button: 0, ctrlKey: false });
  return element;
}

/**
 * Opaque-box front switcher: works whether M4 implements tabs (Radix/pill buttons)
 * or stacked sections with headings. Always verifies the target front heading/panel
 * is rendered in the DOM so missing routes/sections fail genuinely.
 */
export async function openFront(frontRegex) {
  // 1. Check accessible tabs first
  const tabs = screen.queryAllByRole("tab", { name: frontRegex });
  if (tabs.length > 0) {
    triggerPointerClick(tabs[0]);
    await waitFor(() => {
      const activePanels = screen.queryAllByRole("tabpanel");
      const headings = screen.queryAllByRole("heading", { name: frontRegex });
      if (activePanels.length === 0 && headings.length === 0) {
        throw new Error(`Front panel for ${frontRegex} did not activate`);
      }
    });
    const panels = screen.queryAllByRole("tabpanel");
    const visiblePanel = panels.find((p) => !p.hasAttribute("hidden")) || panels[0];
    if (visiblePanel) {
      return {
        container: visiblePanel,
        ...within(visiblePanel),
      };
    }
  }

  // 2. Check pill navigation buttons
  const navButtons = screen.queryAllByRole("button", { name: frontRegex });
  if (navButtons.length > 0) {
    triggerPointerClick(navButtons[0]);
  }

  // 3. Locate the section heading for the requested front
  const headings = await screen.findAllByRole("heading", { name: frontRegex }, { timeout: 4000 });
  const heading = headings[0];
  const sectionContainer =
    heading.closest("section") ||
    heading.closest("[role='tabpanel']") ||
    heading.closest("article") ||
    heading.parentElement?.parentElement ||
    document.body;

  return {
    container: sectionContainer,
    ...within(sectionContainer),
  };
}

/**
 * Finds an input by label, placeholder, or aria-label and updates its value.
 */
export function fillInput(container, labelRegex, value) {
  const scope = within(container || document.body);
  let input =
    scope.queryByLabelText(labelRegex) ||
    scope.queryByPlaceholderText(labelRegex) ||
    scope.queryByRole("spinbutton", { name: labelRegex }) ||
    scope.queryByRole("textbox", { name: labelRegex });

  if (!input) {
    // Fallback: look across document (e.g., Radix Dialog Portal)
    input =
      screen.queryByLabelText(labelRegex) ||
      screen.queryByPlaceholderText(labelRegex) ||
      screen.queryByRole("spinbutton", { name: labelRegex }) ||
      screen.queryByRole("textbox", { name: labelRegex });
  }

  if (!input) {
    throw new Error(`Could not find input matching ${labelRegex}`);
  }

  fireEvent.change(input, { target: { value: String(value) } });
  fireEvent.blur(input);
  return input;
}

export function fillNumericInput(container, labelRegex, value) {
  return fillInput(container, labelRegex, value);
}

/**
 * Selects an option from either a native <select> or a Radix <Select> combobox.
 */
export async function selectOption(container, labelRegex, optionRegex) {
  const scope = within(container || document.body);
  const trigger =
    scope.queryByLabelText(labelRegex) ||
    scope.queryByRole("combobox", { name: labelRegex }) ||
    screen.queryByLabelText(labelRegex) ||
    screen.queryByRole("combobox", { name: labelRegex });

  if (!trigger) {
    throw new Error(`Could not find select/combobox matching ${labelRegex}`);
  }

  if (trigger.tagName === "SELECT") {
    const options = Array.from(trigger.querySelectorAll("option"));
    const match = options.find((o) => optionRegex.test(o.textContent || "") || optionRegex.test(o.value));
    if (!match) {
      throw new Error(`Could not find <option> matching ${optionRegex}`);
    }
    fireEvent.change(trigger, { target: { value: match.value } });
    return match;
  }

  triggerPointerClick(trigger);
  const option = await screen.findByRole("option", { name: optionRegex }, { timeout: 3000 });
  triggerPointerClick(option);
  return option;
}

/**
 * Clicks a button by accessible name (checking scoped container first, then document/dialog portal).
 */
export function clickAction(container, buttonRegex) {
  const scope = within(container || document.body);
  const matches = scope.queryAllByRole("button", { name: buttonRegex });
  const btn = matches[0] || screen.getAllByRole("button", { name: buttonRegex })[0];
  triggerPointerClick(btn);
  return btn;
}

/**
 * Switches active Filial via the global FilialSwitcher dropdown in the header.
 */
export async function switchFilial(currentFilialRegex, targetFilialRegex) {
  const switcherBtn = await screen.findByRole("button", { name: currentFilialRegex }, { timeout: 4000 });
  triggerPointerClick(switcherBtn);
  const item =
    (await screen.findByRole("menuitem", { name: targetFilialRegex }, { timeout: 3000 }).catch(() => null)) ||
    (await screen.findByText(targetFilialRegex, undefined, { timeout: 3000 }));
  triggerPointerClick(item);
}
