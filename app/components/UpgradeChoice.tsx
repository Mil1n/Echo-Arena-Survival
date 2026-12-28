"use client";

import { useEffect, useRef } from "react";
import { UPGRADES, type UpgradeId, type UpgradeOffer } from "../paradox-upgrades";
import "./upgrade-choice.css";

export function UpgradeChoice({ offer, onChoose }: {
  offer: UpgradeOffer;
  onChoose: (id: UpgradeId) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const selected = useRef(false);

  useEffect(() => {
    selected.current = false;
    const previous = document.activeElement;
    // Focus the heading, not a choice: held Enter must not select a card.
    panel.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [offer.level]);

  const choose = (id: UpgradeId) => {
    if (selected.current || !offer.choices.includes(id)) return;
    selected.current = true;
    onChoose(id);
  };

  return (
    <div className="paradox-upgrade-backdrop">
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="paradox-upgrade-heading"
        aria-describedby="paradox-upgrade-hint"
        className="paradox-upgrade-dialog"
        onKeyDown={event => {
          // Keep the keyboard in this mandatory choice without accidentally
          // activating arena controls or dismissing it.
          event.stopPropagation();
          if (event.key === "Escape" || (event.repeat && (event.key === "Enter" || event.key === " "))) {
            event.preventDefault();
          }
          if (event.key === "Tab") {
            const buttons = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
            if (!buttons.length) return;
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            if (index < 0 || (!event.shiftKey && index === buttons.length - 1) || (event.shiftKey && index === 0)) {
              event.preventDefault();
              buttons[event.shiftKey ? buttons.length - 1 : 0].focus();
            }
          }
        }}
      >
        <p className="paradox-upgrade-label">PARADOX · УРОВЕНЬ {offer.level}</p>
        <h2 id="paradox-upgrade-heading">Выбери усиление</h2>
        <p id="paradox-upgrade-hint">Арена на паузе. Выбери одну карту: эффект действует только в этом забеге.</p>
        <div className="paradox-upgrade-grid">
          {offer.choices.map(id => (
            <button type="button" className="paradox-upgrade-card" key={id} onClick={() => choose(id)}>
              <span className="paradox-upgrade-icon" aria-hidden="true">{UPGRADES[id].icon}</span>
              <strong>{UPGRADES[id].title}</strong>
              <span>{UPGRADES[id].description}</span>
              <span className="paradox-upgrade-select">Выбрать <span aria-hidden="true">→</span></span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default UpgradeChoice;
