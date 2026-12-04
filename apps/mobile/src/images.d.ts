/** A bundled image, as Metro hands it to `Image.resolveAssetSource`. */
declare module '*.png' {
  const asset: number
  export default asset
}
