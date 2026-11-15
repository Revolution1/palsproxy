import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {recipeVersionContentSchema,type SubscriptionInput} from '@palsproxy/contracts';
import {useCircleQuery} from '../circle/hooks';
import {QueryView} from '../circle/common';
import {recipeVersionHref} from './links';
export function BindingReference({binding}:{binding:SubscriptionInput['template']}){
 const {t}=useTranslation();
 return binding?<BoundAsset binding={binding}/>:<span className="text-sm text-muted-foreground">{t('historyPreview.none')}</span>;
}
function BoundAsset({binding}:{binding:NonNullable<SubscriptionInput['template']>}){
 const {t}=useTranslation();
 const query=useCircleQuery(`/recipes/${binding.recipe_id}/versions/${binding.version}`,recipeVersionContentSchema);
 return <QueryView query={query}>{query.data&&!query.isError&&<Link className="break-words text-sm font-medium underline underline-offset-4" to={recipeVersionHref(binding.recipe_id,binding.version)}>{query.data.name} · {t('recipes.version',{version:binding.version})}</Link>}</QueryView>;
}
