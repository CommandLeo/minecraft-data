import { Checkbox } from "@ark-ui/react/checkbox";
import { useTheme, type ThemeSelection } from "@wrksz/themes/client";
import { Check, Settings as SettingsIcon } from "lucide-react";
import { useState } from "react";

import { DialogPanel } from "#components/DialogPanel.tsx";
import { useSettings } from "#hooks/useSettings.tsx";
import { LOCALES, useI18n } from "#i18n/index.tsx";
import { localeLabel } from "#i18n/locales.ts";
import { preloadActiveNames } from "#lib/dataset.ts";

export function SettingsDialog() {
  const { settings, update } = useSettings();
  const { theme, setTheme } = useTheme();
  const { t, locale, setLocale } = useI18n();
  const [pendingLocale, setPendingLocale] = useState<string | null>(null);

  return (
    <DialogPanel
      label={t("settings.label")}
      title={t("settings.title")}
      description={t("settings.description")}
      closeLabel={t("settings.close")}
      contentClassName="settings-dialog"
      icon={<SettingsIcon size={15} />}
    >
      <label className="setting-row setting-row-control">
        <span className="setting-copy">
          <span className="setting-title">{t("settings.theme")}</span>
          <span className="setting-description">{t("settings.themeDescription")}</span>
        </span>
        <select
          className="setting-select"
          value={theme ?? "system"}
          onChange={event => setTheme(event.target.value as ThemeSelection)}
        >
          <option value="system">{t("settings.system")}</option>
          <option value="light">{t("settings.light")}</option>
          <option value="dark">{t("settings.dark")}</option>
        </select>
      </label>
      {LOCALES.length > 1 && (
        <label className="setting-row setting-row-control">
          <span className="setting-copy">
            <span className="setting-title">{t("settings.language")}</span>
            <span className="setting-description">{t("settings.languageDescription")}</span>
          </span>
          <select
            className="setting-select"
            value={pendingLocale ?? locale}
            disabled={pendingLocale !== null}
            onChange={async event => {
              const next = event.target.value;
              setPendingLocale(next);
              await setLocale(next, () => preloadActiveNames(next));
              setPendingLocale(null);
            }}
          >
            {LOCALES.map(entry => (
              <option key={entry.locale} value={entry.locale}>
                {localeLabel(entry.locale)}
              </option>
            ))}
          </select>
        </label>
      )}
      <SettingRow
        title={t("settings.groupFamilies")}
        description={t("settings.groupFamiliesDescription")}
        checked={settings.groupFamilies}
        onChange={value => update({ groupFamilies: value })}
      />
      <SettingRow
        title={t("settings.compressFamilyCells")}
        description={t("settings.compressFamilyCellsDescription")}
        checked={settings.compressFamilyCells}
        onChange={value => update({ compressFamilyCells: value })}
      />
      <SettingRow
        title={t("settings.fitColumnsToFilter")}
        description={t("settings.fitColumnsToFilterDescription")}
        checked={settings.fitColumnsToFilter}
        onChange={value => update({ fitColumnsToFilter: value })}
      />
      <SettingRow
        title={t("settings.stickyNameColumn")}
        description={t("settings.stickyNameColumnDescription")}
        checked={settings.stickyNameColumn}
        onChange={value => update({ stickyNameColumn: value })}
      />
      <SettingRow
        title={t("settings.showAllConditionalValues")}
        description={t("settings.showAllConditionalValuesDescription")}
        checked={settings.showAllConditionalValues}
        onChange={value => update({ showAllConditionalValues: value })}
      />
      <SettingRow
        title={t("settings.fillCellBackground")}
        description={t("settings.fillCellBackgroundDescription")}
        checked={settings.fillCellBackground}
        onChange={value => update({ fillCellBackground: value })}
      />
      <SettingRow
        title={t("settings.stripedRows")}
        description={t("settings.stripedRowsDescription")}
        checked={settings.stripedRows}
        onChange={value => update({ stripedRows: value })}
      />
    </DialogPanel>
  );
}

function SettingRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Checkbox.Root
      className="setting-row"
      checked={checked}
      onCheckedChange={details => onChange(Boolean(details.checked))}
    >
      <Checkbox.Control className="checkbox-control">
        <Checkbox.Indicator>
          <Check size={11} strokeWidth={3} />
        </Checkbox.Indicator>
      </Checkbox.Control>
      <Checkbox.Label className="setting-copy">
        <span className="setting-title">{title}</span>
        <span className="setting-description">{description}</span>
      </Checkbox.Label>
      <Checkbox.HiddenInput />
    </Checkbox.Root>
  );
}
