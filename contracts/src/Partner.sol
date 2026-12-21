// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {IPortal, IPortalTypes as T} from "./flap/IPortal.sol";
import {Distribution, DistributionTarget} from "./flap/Distribution.sol";
import {LaunchExtensionHelper} from "./flap/LaunchExtensionHelper.sol";
import {LauncherHelper, LauncherDescription} from "./flap/LauncherHelper.sol";

IPortal constant PORTAL = IPortal(0x000042108465206185A077Edc3F3fd2b49060000);
uint256 constant SUPPLY = 1_000_000 ether;
uint256 constant F = 21888242871839275222246405745257275088548364400416034343698204186575808495617;

struct Policy {
    string name;
    string symbol;
    string meta;
    bytes32 salt;
    address issuer;
    address legacy;
    address trustee;
    uint128 unit;
    uint128 legacyUnit;
    uint128 allocation;
    uint128 conversion;
    uint128 floor;
    uint64 enrollment;
    uint64 cutoff;
    uint32 window;
    uint8[4] minima;
    uint8 batch;
    bytes32 authority;
}

interface Token {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function totalSupply() external view returns (uint256);
    function decimals() external view returns (uint8);
}

interface Pair {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function getReserves() external view returns (uint112, uint112, uint32);
}

// External library uses DELEGATECALL: Portal sees the registered launcher itself.
library Partner {
    function validate(Policy memory c) external view {
        require(block.chainid == 97 && c.enrollment > block.timestamp && c.cutoff > c.enrollment && c.window >= 60);
        require(
            c.issuer != address(0) && c.unit > 0 && c.unit <= type(uint128).max / 8 && c.floor > 0
                && c.floor <= 8 * c.unit
        );
        require(c.batch >= 3 && c.batch <= 8 && c.allocation > 0 && c.salt != 0);
        require(
            bytes(c.name).length > 0 && bytes(c.name).length <= 48 && bytes(c.symbol).length > 0
                && bytes(c.symbol).length <= 12 && bytes(c.meta).length <= 256
        );
        uint256 n;
        for (uint256 i; i < 4; i++) n += c.minima[i];
        require(n <= 8 && uint256(c.cutoff) + 9 * uint256(c.window) <= type(uint64).max);
        if (c.legacy != address(0)) {
            require(c.legacy.code.length != 0 && c.authority != 0 && c.trustee != address(0));
            require(c.legacyUnit != 0 && c.conversion != 0);
        } else {
            require(
                c.legacyUnit == 0 && c.conversion == 0 && c.minima[3] == 0 && c.trustee == address(0)
                    && c.authority == 0
            );
        }
        require(uint256(c.allocation) * 8 < SUPPLY && uint256(c.conversion) * 8 < SUPPLY);
    }

    function description(Policy memory c) external pure returns (string memory) {
        // Minimum raise, smallest pool fraction allowed by the two seat classes.
        uint256 cap = 8 * uint256(c.conversion > c.allocation ? c.conversion : c.allocation);
        return LauncherHelper.toJson(
            LauncherDescription(
                c.name,
                c.symbol,
                address(0),
                c.floor,
                (SUPPLY - cap) * 1e18 / SUPPLY,
                unicode"条件发射",
                "Convene",
                unicode"以最终核验结果为准",
                "Minimum raise and minimum pool share shown. Final split follows proven seats. Trading taxes 3% buy, 5% sell."
            )
        );
    }

    function launch(Policy memory c, address creator, address factory, uint256 quote, uint128 reserve)
        external
        returns (address token, address pool)
    {
        require(PORTAL.getLauncher(address(this)).launcherFactory == factory && quote >= c.floor && reserve > 0);
        T.CreateTaxTokenParams memory p;
        p.name = c.name;
        p.symbol = c.symbol;
        p.meta = c.meta;
        p.salt = c.salt;
        p.totalSupply = SUPPLY;
        p.poolQuote = quote;
        p.poolToken = SUPPLY - reserve;
        p.buyTaxRate = 300;
        p.sellTaxRate = 500;
        p.taxDuration = 30 days;
        p.antiFarmerDuration = 1 days;
        p.feeConfigs = new T.FeeConfig[](3);
        p.feeConfigs[0] = T.FeeConfig(T.FeeSlotType.DEFLATION, 1000, "");
        p.feeConfigs[1] = T.FeeConfig(T.FeeSlotType.LP_BPS, 1500, "");
        p.feeConfigs[2] =
            T.FeeConfig(T.FeeSlotType.DIVIDEND, 7500, abi.encode(T.FeeConfigDividend(address(0), SUPPLY / 1000)));
        (p.extensionID, p.extensionData) = LaunchExtensionHelper.encodeCreator(creator);
        T.CreatorBuyParams memory buy;
        uint256 beforeBalance = address(this).balance;
        (token, pool) = PORTAL.launchTaxTokenV2{value: quote}(
            p, Distribution(DistributionTarget.EXPLICIT, address(this), reserve, ""), buy
        );
        require(address(this).balance + quote == beforeBalance && token != c.legacy);
        require(
            Token(token).totalSupply() == SUPPLY && Token(token).decimals() == 18
                && Token(token).balanceOf(address(this)) == reserve
        );
        checkPair(pool, token, p.poolToken, quote);
    }

    function checkPair(address pool, address token, uint256 supply, uint256 quote) private view {
        address wbnb = 0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd;
        address first = Pair(pool).token0();
        address second = Pair(pool).token1();
        require((first == token && second == wbnb) || (second == token && first == wbnb));
        (uint256 a, uint256 b,) = Pair(pool).getReserves();
        require((first == token ? a : b) == supply && (first == token ? b : a) == quote);
        require(Token(token).balanceOf(pool) == supply && Token(wbnb).balanceOf(pool) == quote);
    }
}
