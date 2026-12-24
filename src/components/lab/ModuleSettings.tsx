"use client";

import { SlidersHorizontal, RotateCcw } from "lucide-react";
import { useId } from "react";
import { EDITABLE_MODULE_OPTIONS, MODULE_REGISTRY } from "@/lib/modules/registry";
import type { HarnessConfig } from "@/lib/types/harness";
import "./module-settings.css";

interface Props {
  harness: HarnessConfig;
  onChange: (options: HarnessConfig["moduleOptions"]) => void;
}

export function ModuleSettings({ harness, onChange }: Props) {
  const uid = useId();
  const active = harness.enabledModules.filter(id => EDITABLE_MODULE_OPTIONS[id]);
  if (active.length === 0) return null;
  const customCount = active.reduce((sum, id) => sum + Object.keys(EDITABLE_MODULE_OPTIONS[id] ?? {}).filter(key => {
    const value = harness.moduleOptions[id]?.[key];
    return value !== undefined && value !== MODULE_REGISTRY[id].defaultOptions[key];
  }).length, 0);

  return <details className="module-settings">
    <summary>
      <SlidersHorizontal size={15} aria-hidden="true"/>
      <span>Module parameters</span>
      <span className="module-settings-badge">{customCount ? `${customCount} tuned` : "Defaults"}</span>
    </summary>
    <p className="module-settings-intro">Tune exactly what the enabled capabilities do. These values are applied to the execution kernel, not just its prompt.</p>
    {active.map(id => {
      const module = MODULE_REGISTRY[id];
      const options = EDITABLE_MODULE_OPTIONS[id]!;
      return <fieldset key={id} className="module-settings-group">
        <legend>{module.shortLabel}</legend>
        {Object.entries(options).map(([key, option]) => {
          const defaultValue = Number(module.defaultOptions[key]);
          const value = Number(harness.moduleOptions[id]?.[key] ?? defaultValue);
          const inputId = `${uid}-${id}-${key}`;
          const setValue = (next: number) => onChange({
            ...harness.moduleOptions,
            [id]: { ...module.defaultOptions, ...harness.moduleOptions[id], [key]: next },
          });
          return <div className="module-settings-control" key={key}>
            <div className="module-settings-label">
              <label htmlFor={inputId}>{option.label}</label>
              <span className="module-settings-value mono">{option.choices?.find(choice=>choice.value===value)?.label ?? value.toLocaleString()}{option.unit && <small> {option.unit}</small>}</span>
              {value !== defaultValue && <button className="module-settings-reset" type="button" onClick={() => setValue(defaultValue)} title={`Reset ${option.label} to ${defaultValue}`} aria-label={`Reset ${option.label}`}><RotateCcw size={12}/></button>}
            </div>
            {option.choices ? <select id={inputId} value={value} onChange={e=>setValue(Number(e.target.value))} aria-describedby={`${inputId}-desc`}>{option.choices.map(choice=><option key={choice.value} value={choice.value}>{choice.label}</option>)}</select> : <>
            <input id={inputId} type="range" min={option.min} max={option.max} step={option.step} value={value} onChange={e => setValue(e.currentTarget.valueAsNumber)} aria-describedby={`${inputId}-desc`}/>
            <div className="module-settings-range mono" aria-hidden="true"><span>{option.min.toLocaleString()}</span><span>{option.max.toLocaleString()}</span></div></>}
            <div id={`${inputId}-desc`} className="module-settings-help">{option.description}</div>
          </div>;
        })}
      </fieldset>;
    })}
  </details>;
}
