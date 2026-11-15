import { useTranslation } from "react-i18next";
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from "./ui/select";
export function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  return (
    <Select
      value={i18n.resolvedLanguage}
      onValueChange={(value) => {try {localStorage.setItem("palsproxy.language", value);} catch {} void i18n.changeLanguage(value);}}
    >
      <SelectTrigger aria-label={t("common.language")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="zh-CN">简体中文</SelectItem>
        <SelectItem value="en">English</SelectItem>
      </SelectContent>
    </Select>
  );
}
