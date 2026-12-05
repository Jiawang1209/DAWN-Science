/** Each async continuation must still own the user's current navigation. */
export function selectionNavigation(read:()=>readonly unknown[]){
  let expected=read(),disposed=false
  const current=()=>{const now=read();return !disposed&&now.length===expected.length&&now.every((value,index)=>Object.is(value,expected[index]))}
  return{current,commit(action:()=>void){if(!current())return false;action();expected=read();return true},dispose(){disposed=true}}
}
