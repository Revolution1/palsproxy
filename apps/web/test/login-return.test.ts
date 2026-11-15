import test from "node:test";
import assert from "node:assert/strict";
import {loginReturn} from "../src/lib/login-return.ts";

test("login targets only probe resource metadata and preserve safe navigation",()=>{
  const id="11111111-1111-4111-8111-111111111111";
  for(const path of ["subscriptions","sources","machines"]){
    assert.deepEqual(loginReturn("/"+path+"/"+id+"?tab=history"),{to:"/"+path+"/"+id+"?tab=history",probe:"/"+path+"/"+id});
  }
  assert.deepEqual(loginReturn("/profiles/"+id+"?tab=code"),{to:"/subscriptions/"+id+"?tab=code",probe:"/subscriptions/"+id});
  assert.equal(loginReturn("/sources/new").probe,null);
  assert.equal(loginReturn("/recipes/"+id+"/versions/1/apply").probe,"/recipes/"+id+"/versions/1");
  assert.equal(loginReturn("/recipes/shared/"+id).probe,"/recipe-shares/"+id);
  assert.equal(loginReturn("/machines/"+id+"/nodes/"+id).probe,"/machines/"+id+"/nodes/"+id);
  for(const value of [null,"", "https://example.invalid", "//example.invalid", "/\\example.invalid", "/sources#bad", "/sources\n", "/subscriptions/"+id+"/link", "/recipes/"+id+"/versions/0", "/admin/not-a-page"]){
    assert.deepEqual(loginReturn(value),{to:"/subscriptions",probe:null});
  }
});
