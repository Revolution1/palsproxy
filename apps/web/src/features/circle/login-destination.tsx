import {useTranslation} from "react-i18next";
import {ResourcePage} from "../../components/resource-page";
import {useContext} from "react";
import {useQuery} from "@tanstack/react-query";
import {Navigate, useLocation} from "react-router-dom";
import {z} from "@palsproxy/contracts";
import {api, ApiError} from "../../lib/api";
import {loginReturn, type LoginReturn} from "../../lib/login-return";
import {ActorContext} from "./hooks";
import {QueryView, queryAccessDenied} from "./common";

export function LoginDestination() {
  const {search} = useLocation();
  const destination = loginReturn(new URLSearchParams(search).get("returnTo"));
  return destination.probe
    ? <AuthorizedDestination key={destination.to} destination={destination}/>
    : <Navigate replace to={destination.to}/>;
}

function AuthorizedDestination({destination}: {destination: LoginReturn}) {
  const actor = useContext(ActorContext);
  const {t} = useTranslation();
  const query = useQuery({
    queryKey: ["login-destination", actor, destination.probe],
    queryFn: async ({signal}) => {
      await api("/api/v1" + destination.probe, z.unknown(), {signal});
      return true;
    },
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  if (queryAccessDenied(query) || (query.isError && query.error instanceof ApiError && query.error.code === "invalid_input")) {
    return <Navigate replace to="/subscriptions"/>;
  }
  // Wait for this login's check even if a prior success remains in the cache.
  if (query.isSuccess && !query.isFetching) return <Navigate replace to={destination.to}/>;
  return <ResourcePage backTo="/subscriptions" title={t("auth.returnTitle")} description={t("auth.returnHint")}><section className="panel max-w-xl [&>div]:space-y-4"><QueryView query={{...query, data: undefined, isPending: query.isPending || query.isFetching}}>{null}</QueryView></section></ResourcePage>;
}
