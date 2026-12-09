/** Ways to go somewhere, for any page or panel: openAsset(code), openWo(wo), go({ view, sect }). */
import { createContext, useContext } from 'react'

export const NavContext = createContext({ openAsset: () => {}, openWo: () => {}, go: () => {} })
export const useNav = () => useContext(NavContext)
