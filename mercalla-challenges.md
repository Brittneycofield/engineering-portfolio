# Mercalla engineering challenge casebook

**Brittney J. Cofield** · Technical support and systems engineering

The [recorded runs](mercalla-results.json) pair each starting preset with a specific intervention and a second trace. All 12 reruns met their three acceptance criteria. The results describe deterministic software simulations. Hardware, users, incidents and peer decisions are synthetic.

## Hardware and fault isolation

| Lab and starting preset | Intervention | Measured outcome |
| --- | --- | --- |
| GPU thermal lab · *Blocked intake* | Restore airflow and raise fan speed from 75% to 90%. | Peak temperature fell from 87.5 to 81.8 °C. Throttling fell from 107 seconds to zero. |
| Mercury-10 verification · *Backpressure* | Reduce receiver wait from 50 to 24 cycles. | The transfer completed at edge 220, down from 246. A separate seeded sweep completed 10,000 transfers with zero protocol violations. |
| ECC memory controller · *Single error* | Inject a two-bit fault across positions 39 and 1. | The decoder withheld the damaged word. The warning is the intended protective response. The sweep detected all 741 pairs. |

## Operating systems and recovery

| Lab and starting preset | Intervention | Measured outcome |
| --- | --- | --- |
| Mercalla OS Aurora 2.0 · *Permission audit* | Protect code pages and increase the frame count from five to seven. | Denied writes rose from zero to four out of four. Page faults fell from 25 to 18. |
| Mercury hypervisor · *Cold restart* | Resume from the last snapshot after the tick 13 outage. | Lost work fell from 84 units to 14. All four guests completed, up from two. The model assumes zero snapshot overhead. |
| Mercalla system recovery · *Temporary fix* | Replay the MercSearch journal and persist the repair before reboot. | Reboot checks improved from one to four out of four. The restored endpoint exposed all 125 records. |

## Client support and infrastructure

| Lab and starting preset | Intervention | Measured outcome |
| --- | --- | --- |
| Enterprise service desk · *Late acknowledgment* | Update the 44 affected users at intake. Keep the 14-minute queue delay. | First reply moved from minute 32 to minute 14, inside the 15-minute target. Data Operations retained the two-reading verification step. |
| Network operations · *DNS incident* | Restore the Birch resolver and shorten the probe interval to 10 seconds. | Detection improved from 45 to 30 seconds. All 64 affected paths recovered. |
| Community tech support · *Written guidance* | Model confirmation that the user can read the document after resetting zoom. | The case stayed open at three of four steps until simulated confirmation allowed closure. |

## Engineering coordination

| Lab and starting preset | Intervention | Measured outcome |
| --- | --- | --- |
| Open source engineering · *No reviewers* | Give three authors two daily review slots and assume first-pass acceptance. | Merges rose from zero to ten. Both modeled releases finished by day 20. |
| Incident command center · *Misrouted* | Assign the cooling remedy to Compute and retain independent verification. | The drill logged a client update at minute five. The exercise reached verified recovery at minute 15. |
| Engineering design review · *Recovery gap* | Supply the simulated rollback verification while holding coverage at 94% and reviewer count at two. | The proposal cleared all four release checks, up from three. |

## Two guided reproductions

### Find the cooling threshold

1. Run *Blocked intake* at 98% load and 32 °C ambient temperature.
2. Set **Cooling scenario** to **Healthy** and **Fan speed** to 90%. Verify zero throttling across 180 seconds.
3. Keep airflow healthy and compare 83% with 84%. The first setting produced nine seconds of throttling. At 84%, the peak reached 84.8 °C with zero throttling. This was the lowest passing whole-percent speed in this model.

### Separate outage detection from service restoration

1. Run *DNS incident* on outage 10. The Birch resolver times out while the uplink probe succeeds.
2. Select **Restore DNS**. Keep three missed probes and a 15-second interval. All 64 paths recover, yet detection takes 45 seconds.
3. Set the interval to 10 seconds. Detection now meets the 30-second target. The recovery trace confirms all 320 paths are reachable at second 190.

## Reproduce the checks

The [two-page report](Mercalla-Engineering-Results.pdf) summarizes the results. To compare the traces directly, run `node verify-mercalla.cjs` from this repository with Node.js 24. The [script](verify-mercalla.cjs) uses the accompanying [JSON record](mercalla-results.json) and has no package dependencies.

For interactive controls and individual source modules, download the [laboratory ZIP](Mercalla-Lab-GitHub.zip), extract it and open `mercalla-lab/dist/index.html`. Choose **Portfolio** to replay each solution. To run the complete checks from the extracted `mercalla-lab` directory, use the commands below.

```sh
node tests/verify.cjs
node tests/run.cjs --check
```

The **91 model checks** test simulator behavior. The **36 acceptance criteria** assess the 12 interventions. The **125 sensitivity cases** vary settings across six models to find boundaries. Some settings deliberately miss their targets.
