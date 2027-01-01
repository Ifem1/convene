// Informational arithmetic for the previously tested synthetic 5-native,
// 3-legacy, one-replacement scenario. This is not authorization to fund or
// proof that Flap's mutable configuration will accept a future transaction.
const WAD=10n**18n;
const ceil=(n,d)=>(n+d-1n)/d;
export function syntheticSuccessBudget({priceUsdWad,multiplierBps,deployerBalanceWei}){
 if(typeof priceUsdWad!=='bigint'||priceUsdWad<=0n||typeof multiplierBps!=='bigint'||multiplierBps<=0n||multiplierBps>65535n||typeof deployerBalanceWei!=='bigint'||deployerBalanceWei<0n)throw Error('Invalid budget inputs');
 const supply=1000000n*WAD,pool=990000n*WAD,baseUsd=750n*WAD;
 const minQuote=ceil(baseUsd*multiplierBps*supply*WAD,10000n*pool*priceUsdWad);
 const unit=ceil(minQuote,5n),accepted=unit*5n,legacy=3n*WAD/1000n;
 const peak=unit*6n+legacy;
 return {minQuoteWei:minQuote,unitWei:unit,acceptedWei:accepted,legacyCollateralWei:legacy,peakWei:peak,
  fundingShortfallWei:peak>deployerBalanceWei?peak-deployerBalanceWei:0n,
  balanceAbovePeakBeforeGasWei:deployerBalanceWei>peak?deployerBalanceWei-peak:0n};
}
