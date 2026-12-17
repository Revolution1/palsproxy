import { BuiltinRecipeDetail } from "./builtins";
import { SharedRecipeDetail } from "./shared";
import { Routes, Route, Navigate, useSearchParams } from "react-router-dom";
import { RecipeApply } from "./apply";
import { RecipeDetail } from "./detail";
import { RecipeCatalog } from "./scope-tabs";
import { recipeVersionHref } from "./links";

function RecipeIndex() {
  const [search] = useSearchParams();
  const id = search.get("recipe");
  return id ? (
    <Navigate
      replace
      to={recipeVersionHref(id, search.get("version") ?? "1", search)}
    />
  ) : (
    <RecipeCatalog />
  );
}
export default function RecipeLibrary() {
  return (
    <Routes>
      <Route index element={<RecipeIndex />} />
      <Route
        path="builtin/:slug/versions/:version"
        element={<BuiltinRecipeDetail />}
      />
      <Route path="shared/:id" element={<SharedRecipeDetail />} />
      <Route path=":id/versions/:version/apply" element={<RecipeApply />} />
      <Route path=":id/versions/:version" element={<RecipeDetail />} />
      <Route path="*" element={<Navigate to="/recipes" replace />} />
    </Routes>
  );
}
